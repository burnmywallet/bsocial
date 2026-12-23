"""Friend requests and the friend list.

Friendship is symmetric, but the request that created it is directional. Every
decision here is deny by default: a blocked pair cannot become friends, a stranger
cannot read a private account's friend list, and an unknown request id is 404.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.models import Friendship, User
from app.models.enums import FriendshipStatus, UserStatus
from app.schemas.user import UserCard
from app.services import audit
from app.services import profiles as profile_service


def friendship_between(db: Session, a: uuid.UUID, b: uuid.UUID) -> Friendship | None:
    return db.scalar(
        select(Friendship).where(
            or_(
                and_(Friendship.requester_id == a, Friendship.addressee_id == b),
                and_(Friendship.requester_id == b, Friendship.addressee_id == a),
            )
        )
    )


def are_friends(db: Session, a: uuid.UUID, b: uuid.UUID) -> bool:
    row = friendship_between(db, a, b)
    return row is not None and row.status == FriendshipStatus.ACCEPTED


def friend_status(db: Session, viewer: User | None, target: User) -> str:
    """What the viewer's relationship to `target` looks like, for the UI."""
    if viewer is None or viewer.id == target.id:
        return "none"
    row = friendship_between(db, viewer.id, target.id)
    if row is None:
        return "none"
    if row.status == FriendshipStatus.ACCEPTED:
        return "friends"
    if row.status == FriendshipStatus.PENDING:
        return "request_sent" if row.requester_id == viewer.id else "request_received"
    return "none"


def friends_count(db: Session, user_id: uuid.UUID) -> int:
    stmt = select(func.count()).select_from(Friendship).where(
        Friendship.status == FriendshipStatus.ACCEPTED,
        or_(Friendship.requester_id == user_id, Friendship.addressee_id == user_id),
    )
    return int(db.scalar(stmt) or 0)


def _require_active(target: User) -> None:
    if target.status != UserStatus.ACTIVE:
        raise NotFoundError("Account not found")


def send_request(db: Session, user: User, target: User) -> Friendship:
    if target.id == user.id:
        raise ValidationError("You cannot add yourself as a friend")
    _require_active(target)
    if profile_service.is_blocked_between(db, user.id, target.id):
        raise NotFoundError("Account not found")

    existing = friendship_between(db, user.id, target.id)
    if existing is None:
        row = Friendship(requester_id=user.id, addressee_id=target.id, status=FriendshipStatus.PENDING)
        db.add(row)
        db.flush()
        audit.record(db, action="friends.request_sent", actor_id=user.id, target_type="user", target_id=target.id)
        _notify_friend(db, user, target, row, accepted=False)
        return row

    if existing.status == FriendshipStatus.ACCEPTED:
        raise ConflictError("You are already friends")
    if existing.status == FriendshipStatus.PENDING:
        if existing.requester_id == user.id:
            raise ConflictError("You already sent a friend request")
        # The other side asked first: the two requests meet and become a friendship.
        # The row's addressee is the account that is answering it now.
        addressee = db.get(User, existing.addressee_id)
        if addressee is None:
            raise NotFoundError("Account not found")
        return respond(db, addressee, existing, accept=True)
    # A declined request can be sent again, by either side.
    existing.requester_id = user.id
    existing.addressee_id = target.id
    existing.status = FriendshipStatus.PENDING
    existing.responded_at = None
    db.flush()
    audit.record(db, action="friends.request_sent", actor_id=user.id, target_type="user", target_id=target.id)
    return existing


def get_request(db: Session, user: User, request_id: uuid.UUID) -> Friendship:
    """Only the addressee may answer a request; anyone else gets 404."""
    row = db.get(Friendship, request_id)
    if row is None or row.addressee_id != user.id or row.status != FriendshipStatus.PENDING:
        raise NotFoundError("Friend request not found")
    return row


def respond(db: Session, user: User, row: Friendship, *, accept: bool) -> Friendship:
    if row.addressee_id != user.id or row.status != FriendshipStatus.PENDING:
        raise NotFoundError("Friend request not found")
    row.status = FriendshipStatus.ACCEPTED if accept else FriendshipStatus.DECLINED
    row.responded_at = datetime.now(timezone.utc)
    db.flush()
    if accept:
        requester = db.get(User, row.requester_id)
        if requester is not None:
            _notify_friend(db, user, requester, row, accepted=True)
    audit.record(
        db,
        action="friends.request_accepted" if accept else "friends.request_declined",
        actor_id=user.id,
        target_type="user",
        target_id=row.requester_id,
    )
    return row


def remove_friend(db: Session, user: User, other: User) -> None:
    row = friendship_between(db, user.id, other.id)
    if row is None or row.status != FriendshipStatus.ACCEPTED:
        raise NotFoundError("You are not friends with that account")
    db.delete(row)
    db.flush()
    audit.record(db, action="friends.removed", actor_id=user.id, target_type="user", target_id=other.id)


def _cards(db: Session, viewer: User | None, users: list[User]) -> list[UserCard]:
    return [profile_service.card_for(db, user, viewer) for user in users]


def incoming_requests(db: Session, user: User) -> list[tuple[Friendship, User]]:
    rows = db.scalars(
        select(Friendship)
        .where(Friendship.addressee_id == user.id, Friendship.status == FriendshipStatus.PENDING)
        .order_by(Friendship.created_at.desc())
    )
    out: list[tuple[Friendship, User]] = []
    for row in rows:
        requester = db.get(User, row.requester_id)
        if requester is not None and not profile_service.is_blocked_between(db, user.id, requester.id):
            out.append((row, requester))
    return out


def outgoing_requests(db: Session, user: User) -> list[tuple[Friendship, User]]:
    rows = db.scalars(
        select(Friendship)
        .where(Friendship.requester_id == user.id, Friendship.status == FriendshipStatus.PENDING)
        .order_by(Friendship.created_at.desc())
    )
    out: list[tuple[Friendship, User]] = []
    for row in rows:
        addressee = db.get(User, row.addressee_id)
        if addressee is not None and not profile_service.is_blocked_between(db, user.id, addressee.id):
            out.append((row, addressee))
    return out


def friends_of(db: Session, target: User, viewer: User | None, limit: int, offset: int) -> tuple[list[UserCard], int]:
    """Read a friend list, deny by default.

    The owner, staff, an existing friend and anyone who may already see the profile
    can read it. A private account's friends stay hidden from everyone else.
    """
    is_self = viewer is not None and viewer.id == target.id
    is_staff = viewer is not None and viewer.is_staff
    is_friend = viewer is not None and are_friends(db, viewer.id, target.id)
    if not (is_self or is_staff or is_friend or profile_service.can_view_profile(db, target, viewer)):
        return [], 0
    if not (is_self or is_staff):
        # The account's own answer about who may read its friend list, on top of the
        # profile rule: a public profile can still keep its friends to itself.
        policy = target.settings.who_can_see_friends
        if policy == "only_me":
            return [], 0
        if policy == "friends" and not is_friend:
            return [], 0

    rows = list(
        db.scalars(
            select(Friendship)
            .where(
                Friendship.status == FriendshipStatus.ACCEPTED,
                or_(Friendship.requester_id == target.id, Friendship.addressee_id == target.id),
            )
            .order_by(Friendship.created_at.desc())
        )
    )
    friends: list[User] = []
    for row in rows:
        other_id = row.addressee_id if row.requester_id == target.id else row.requester_id
        other = db.get(User, other_id)
        if other is None or other.status != UserStatus.ACTIVE:
            continue
        if viewer is not None and profile_service.is_blocked_between(db, viewer.id, other.id):
            continue
        friends.append(other)
    total = len(friends)
    page = friends[offset: offset + limit]
    return _cards(db, viewer, page), total


def _notify_friend(db: Session, actor: User, recipient: User, row: Friendship, *, accepted: bool) -> None:
    from app.models.enums import NotificationType
    from app.services import notifications as notification_service

    notification_service.notify(
        db,
        recipient_id=recipient.id,
        actor_id=actor.id,
        kind=NotificationType.FRIEND_ACCEPTED if accepted else NotificationType.FRIEND_REQUEST,
        target_type="friendship",
        target_id=row.id,
    )
