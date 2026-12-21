"""Profile reads/writes, the follow graph and account lifecycle."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError
from app.core.security import verify_password
from app.models import (
    Block,
    EmailToken,
    Follow,
    MediaFile,
    RefreshToken,
    TwoFactorBackupCode,
    User,
    UserSettings,
)
from app.models.enums import (
    AudienceVisibility,
    FollowStatus,
    MediaVisibility,
    ProfileVisibility,
    UserRole,
    UserStatus,
)
from app.schemas.user import MediaOut, MeOut, ProfileOut, PublicUser, UserCard
from app.services import audit
from app.services import media as media_service
from app.services import titles as title_service


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _media_out(media: MediaFile | None) -> MediaOut | None:
    if media is None or media.deleted_at is not None:
        return None
    return MediaOut(
        id=media.id,
        mime_type=media.mime_type,
        kind=media.kind.value,
        width=media.width,
        height=media.height,
        url=media_service.media_url(media) or "",
        thumbnail_url=f"/api/v1/media/{media.id}?variant=thumb",
    )


def build_profile_out(
    db: Session, user: User, *, include_birthday: bool = False, include_gender: bool = False
) -> ProfileOut:
    profile = user.profile
    avatar = db.get(MediaFile, profile.avatar_media_id) if profile.avatar_media_id else None
    cover = db.get(MediaFile, profile.cover_media_id) if profile.cover_media_id else None
    return ProfileOut(
        display_name=profile.display_name,
        bio=profile.bio,
        location=profile.location,
        website=profile.website,
        gender=profile.gender if include_gender else None,
        gender_visibility=profile.gender_visibility,
        birthday=profile.birthday if include_birthday else None,
        birthday_visibility=profile.birthday_visibility,
        visibility=profile.visibility,
        verification_status=profile.verification_status,
        avatar=_media_out(avatar),
        cover=_media_out(cover),
    )


def me_out(db: Session, user: User) -> MeOut:
    profile = build_profile_out(db, user, include_birthday=True, include_gender=True)
    return MeOut(
        id=user.id,
        email=user.email,
        username=user.username,
        role=user.role,
        status=user.status,
        email_verified=user.email_verified,
        two_factor_enabled=user.two_factor_enabled,
        has_password=user.has_password,
        display_name=user.profile.display_name,
        avatar_url=(profile.avatar.url if profile.avatar else None),
        created_at=user.created_at,
        settings=user.settings,
        profile=profile,
        title=title_service.title_out(title_service.current(db, user)),
        titles=[title_service.title_out(row) for row in title_service.history(db, user)],
    )


def _follow_row(db: Session, follower_id: uuid.UUID, following_id: uuid.UUID) -> Follow | None:
    return db.scalar(select(Follow).where(Follow.follower_id == follower_id, Follow.following_id == following_id))


def is_blocked_between(db: Session, a: uuid.UUID, b: uuid.UUID) -> bool:
    return (
        db.scalar(
            select(func.count())
            .select_from(Block)
            .where(
                or_(
                    and_(Block.blocker_id == a, Block.blocked_id == b),
                    and_(Block.blocker_id == b, Block.blocked_id == a),
                )
            )
        )
        or 0
    ) > 0


def followers_count(db: Session, user_id: uuid.UUID) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(Follow)
            .where(Follow.following_id == user_id, Follow.status == FollowStatus.ACCEPTED)
        )
        or 0
    )


def following_count(db: Session, user_id: uuid.UUID) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(Follow)
            .where(Follow.follower_id == user_id, Follow.status == FollowStatus.ACCEPTED)
        )
        or 0
    )


def cards_for(db: Session, viewer: User | None, users: list[User]) -> dict[uuid.UUID, UserCard]:
    """Build author cards for a page of rows with a fixed number of queries.

    A feed, a comment thread and a search page all need the same five facts per author.
    Asking per row is the classic N+1; this asks once for the whole page.
    """
    if not users:
        return {}
    avatar_ids = {user.profile.avatar_media_id for user in users if user.profile.avatar_media_id}
    avatars: dict[uuid.UUID, MediaFile] = {}
    if avatar_ids:
        avatars = {
            media.id: media for media in db.scalars(select(MediaFile).where(MediaFile.id.in_(avatar_ids)))
        }
    following: set[uuid.UUID] = set()
    follows_you: set[uuid.UUID] = set()
    if viewer is not None:
        others = [user.id for user in users if user.id != viewer.id]
        if others:
            following = set(
                db.scalars(
                    select(Follow.following_id).where(
                        Follow.follower_id == viewer.id, Follow.following_id.in_(others)
                    )
                )
            )
            follows_you = set(
                db.scalars(
                    select(Follow.follower_id).where(
                        Follow.follower_id.in_(others), Follow.following_id == viewer.id
                    )
                )
            )
    return {
        user.id: UserCard(
            id=user.id,
            username=user.username,
            display_name=user.profile.display_name,
            avatar_url=media_service.media_url(avatars.get(user.profile.avatar_media_id)),
            is_following=user.id in following,
            follows_you=user.id in follows_you,
            is_private=user.profile.visibility == ProfileVisibility.PRIVATE,
        )
        for user in users
    }


def card_for(db: Session, user: User, viewer: User | None) -> UserCard:
    return cards_for(db, viewer, [user])[user.id]


def _is_blocked(db: Session, ctx, a: uuid.UUID, b: uuid.UUID) -> bool:
    if ctx is not None:
        return ctx.is_blocked(a, b)
    return is_blocked_between(db, a, b)


def _follow_status(db: Session, ctx, follower_id: uuid.UUID, following_id: uuid.UUID) -> FollowStatus | None:
    if ctx is not None:
        return ctx.follow_status(follower_id, following_id)
    row = _follow_row(db, follower_id, following_id)
    return row.status if row is not None else None


def can_view_profile(db: Session, target: User, viewer: User | None, ctx=None) -> bool:
    """The single place that decides whether a viewer may see a profile.

    Deny by default: an account that is not active does not exist for anyone but an
    administrator, a private profile is visible only to the owner and accepted
    followers, and a block cuts access in both directions.
    """
    if viewer is not None and viewer.id == target.id:
        return True
    if viewer is not None and viewer.role == UserRole.ADMIN:
        return True
    if target.status != UserStatus.ACTIVE:
        return False
    if viewer is not None and _is_blocked(db, ctx, viewer.id, target.id):
        return False
    if target.profile.visibility == ProfileVisibility.PUBLIC:
        return True
    if viewer is None:
        return False
    return _follow_status(db, ctx, viewer.id, target.id) == FollowStatus.ACCEPTED


ACTIVITY_WINDOW = timedelta(minutes=5)


def can_comment(db: Session, author: User, viewer: User | None, ctx=None) -> bool:
    """Whether a viewer may comment on content this account owns personally.

    A group or page post is governed by its container's roles, not by the author's own
    setting, so this is only ever asked about personal content.
    """
    if viewer is None:
        return False
    if viewer.id == author.id or viewer.role in {UserRole.ADMIN, UserRole.MODERATOR}:
        return True
    policy = author.settings.who_can_comment
    if policy == "nobody":
        return False
    if policy == "followers":
        return _follow_status(db, ctx, viewer.id, author.id) == FollowStatus.ACCEPTED
    return True


def activity_for(db: Session, target: User, viewer: User | None) -> dict:
    """How active an account is, or nothing at all when it keeps that private.

    The owner always sees their own status, and an account that cannot see the profile
    cannot see its activity either.
    """
    if viewer is not None and viewer.id == target.id:
        pass
    else:
        if not can_view_profile(db, target, viewer):
            return {"visible": False, "active_now": False, "last_active_at": None}
        if not target.settings.show_activity_status:
            return {"visible": False, "active_now": False, "last_active_at": None}
    stamp = target.last_active_at
    if stamp is None:
        return {"visible": True, "active_now": False, "last_active_at": None}
    return {"visible": True, "active_now": (utcnow() - stamp) <= ACTIVITY_WINDOW, "last_active_at": stamp}


def media_visibility_for(user: User) -> MediaVisibility:
    """Uploads inherit the account's visibility: private account, private media."""
    return (
        MediaVisibility.PRIVATE
        if user.profile.visibility == ProfileVisibility.PRIVATE
        else MediaVisibility.PUBLIC
    )


def sync_media_visibility(db: Session, user: User) -> None:
    target = media_visibility_for(user)
    for media in db.scalars(
        select(MediaFile).where(MediaFile.owner_id == user.id, MediaFile.deleted_at.is_(None))
    ):
        media.visibility = target
    db.flush()


def public_user(db: Session, target: User, viewer: User | None) -> PublicUser:
    card = card_for(db, target, viewer)
    follow = _follow_row(db, viewer.id, target.id) if viewer and viewer.id != target.id else None
    blocked = is_blocked_between(db, viewer.id, target.id) if viewer else False
    is_self = viewer is not None and viewer.id == target.id
    accepted_follower = follow is not None and follow.status == FollowStatus.ACCEPTED
    can_see_details = can_view_profile(db, target, viewer)

    birthday_visible = (
        is_self
        or target.profile.birthday_visibility == AudienceVisibility.PUBLIC
        or (target.profile.birthday_visibility == AudienceVisibility.FOLLOWERS and accepted_follower)
    )
    gender_visible = (
        is_self
        or target.profile.gender_visibility == AudienceVisibility.PUBLIC
        or (target.profile.gender_visibility == AudienceVisibility.FOLLOWERS and accepted_follower)
    )

    profile = None
    bio = location = website = birthday = gender = None
    if can_see_details:
        profile = build_profile_out(db, target, include_birthday=birthday_visible, include_gender=gender_visible)
        bio = target.profile.bio
        location = target.profile.location
        website = target.profile.website
        if birthday_visible:
            birthday = target.profile.birthday
        if gender_visible:
            gender = target.profile.gender

    return PublicUser(
        id=target.id,
        username=target.username,
        display_name=target.profile.display_name,
        avatar_url=card.avatar_url,
        is_following=card.is_following,
        follows_you=card.follows_you,
        is_private=card.is_private,
        bio=bio,
        location=location,
        website=website,
        gender=gender,
        birthday=birthday,
        profile=profile,
        followers_count=followers_count(db, target.id),
        following_count=following_count(db, target.id),
        posts_count=posts_count(db, target, viewer),
        friends_count=_friends_count(db, target),
        friend_status=_friend_status(db, viewer, target),
        restricted=not can_see_details,
        follow_status=follow.status.value if follow else None,
        is_blocked=blocked,
        joined_at=target.created_at,
        title=title_service.title_out(title_service.current(db, target)),
        titles=[title_service.title_out(row) for row in title_service.history(db, target)],
    )


def _friends_count(db: Session, target: User) -> int:
    from app.services import friends as friend_service

    return friend_service.friends_count(db, target.id)


def _friend_status(db: Session, viewer: User | None, target: User) -> str:
    from app.services import friends as friend_service

    return friend_service.friend_status(db, viewer, target)


def posts_count(db: Session, author: User, viewer: User | None) -> int:
    """How many posts the viewer is allowed to know exist.

    The total follows the same rules as reading a post: a private account exposes
    none of them to outsiders, a private post is only ever counted for its author,
    and a followers-only post needs an accepted follow.
    """
    from app.models import Content

    stmt = (
        select(func.count())
        .select_from(Content)
        .where(Content.author_id == author.id, Content.deleted_at.is_(None))
    )
    if viewer is not None and viewer.id == author.id:
        return int(db.scalar(stmt) or 0)

    row = _follow_row(db, viewer.id, author.id) if viewer is not None else None
    follower = row is not None and row.status == FollowStatus.ACCEPTED
    if author.profile.visibility != ProfileVisibility.PUBLIC and not follower:
        return 0
    if not follower:
        stmt = stmt.where(Content.visibility == AudienceVisibility.PUBLIC)
    else:
        stmt = stmt.where(Content.visibility != AudienceVisibility.PRIVATE)
    return int(db.scalar(stmt) or 0)


def update_profile(db: Session, user: User, payload: dict, *, ip: str | None = None,
                   user_agent: str | None = None) -> User:
    from app.services import banned_words as word_service
    from app.services import media as media_service

    # The words the owner refuses apply to the words a person writes about themselves too.
    word_service.enforce(db, actor=user, text=payload.get("display_name"), field="display name")
    word_service.enforce(db, actor=user, text=payload.get("bio"), field="bio")

    profile = user.profile
    changed: dict[str, object] = {}
    for field, value in list(payload.items()):
        # The API names the pictures avatar_id and cover_id; the profile stores
        # media rows, so a picture is swapped here and the old file is cleaned up.
        if field in {"avatar_id", "cover_id"}:
            what = "profile picture" if field == "avatar_id" else "cover photo"
            media = media_service.owned_image(db, user, value, what=what)
            column = "avatar_media_id" if field == "avatar_id" else "cover_media_id"
            old_id = getattr(profile, column)
            if media is None:
                setattr(profile, column, None)
                changed[column] = None
                continue
            if old_id == media.id:
                continue
            setattr(profile, column, media.id)
            changed[column] = str(media.id)
            if old_id:
                previous = db.get(MediaFile, old_id)
                if previous is not None:
                    media_service.delete_media(db, previous)
            continue
        if field == "website" and value is not None:
            value = str(value)
        if getattr(profile, field) != value:
            setattr(profile, field, value)
            changed[field] = str(value)
    if "visibility" in changed:
        sync_media_visibility(db, user)
    if changed:
        audit.record(db, action="profile.updated", actor_id=user.id, target_type="user", target_id=user.id,
                     metadata={"fields": sorted(changed)}, ip_address=ip, user_agent=user_agent)
    db.flush()
    return user


def update_settings(db: Session, user: User, payload: dict) -> User:
    row = user.settings
    for field, value in payload.items():
        if value is None:
            continue
        setattr(row, field, value)
    db.flush()
    return user


def _notify_follow(db: Session, follower: User, target: User, row: Follow) -> None:
    from app.models.enums import NotificationType
    from app.services import notifications as notification_service

    if row.status == FollowStatus.ACCEPTED:
        notification_service.notify(
            db,
            recipient_id=target.id,
            actor_id=follower.id,
            kind=NotificationType.FOLLOW,
            target_type="user",
            target_id=follower.id,
        )


def follow(db: Session, follower: User, target: User, *, ip: str | None = None) -> Follow:
    if follower.id == target.id:
        raise ValidationError("You cannot follow yourself")
    if is_blocked_between(db, follower.id, target.id):
        raise ForbiddenError("You cannot follow this account")
    if target.status in {UserStatus.BANNED, UserStatus.DELETED}:
        raise NotFoundError("Account not found")
    existing = _follow_row(db, follower.id, target.id)
    if existing is not None:
        if existing.status == FollowStatus.PENDING:
            raise ConflictError("Follow request already pending")
        raise ConflictError("You already follow this account")
    if target.settings.who_can_follow == "followers":
        # The setting is enforced, not just stored: someone who is not following yet cannot
        # start. An account that already follows got its answer above, so reaching this line
        # means a new follower, and the refusal says why instead of failing silently.
        raise ForbiddenError("This account only lets its existing followers follow it")
    requires_approval = target.profile.visibility == ProfileVisibility.PRIVATE
    row = Follow(
        follower_id=follower.id,
        following_id=target.id,
        status=FollowStatus.PENDING if requires_approval else FollowStatus.ACCEPTED,
        accepted_at=None if requires_approval else utcnow(),
    )
    db.add(row)
    db.flush()
    audit.record(db, action="social.follow", actor_id=follower.id, target_type="user", target_id=target.id,
                 metadata={"status": row.status.value}, ip_address=ip)
    _notify_follow(db, follower, target, row)
    return row


def unfollow(db: Session, follower: User, target: User) -> None:
    row = _follow_row(db, follower.id, target.id)
    if row is None:
        raise NotFoundError("You are not following this account")
    db.delete(row)
    db.flush()
    audit.record(db, action="social.unfollow", actor_id=follower.id, target_type="user", target_id=target.id)


def pending_requests(db: Session, user: User) -> list[Follow]:
    return list(
        db.scalars(
            select(Follow)
            .where(Follow.following_id == user.id, Follow.status == FollowStatus.PENDING)
            .order_by(Follow.created_at.desc())
        )
    )


def respond_to_request(db: Session, user: User, request_id: uuid.UUID, accept: bool) -> Follow | None:
    row = db.get(Follow, request_id)
    if row is None or row.following_id != user.id:
        raise NotFoundError("Follow request not found")
    if accept:
        row.status = FollowStatus.ACCEPTED
        row.accepted_at = utcnow()
        audit.record(db, action="social.follow_accepted", actor_id=user.id, target_type="user", target_id=row.follower_id)
    else:
        db.delete(row)
        audit.record(db, action="social.follow_declined", actor_id=user.id, target_type="user", target_id=row.follower_id)
    db.flush()
    return row


def followers_of(db: Session, user: User, viewer: User | None, limit: int, offset: int) -> tuple[list[UserCard], int]:
    stmt = (
        select(User)
        .join(Follow, Follow.follower_id == User.id)
        .where(Follow.following_id == user.id, Follow.status == FollowStatus.ACCEPTED)
        .order_by(Follow.created_at.desc())
    )
    users = list(db.scalars(stmt.limit(limit).offset(offset)))
    return [card_for(db, item, viewer) for item in users], followers_count(db, user.id)


def following_of(db: Session, user: User, viewer: User | None, limit: int, offset: int) -> tuple[list[UserCard], int]:
    stmt = (
        select(User)
        .join(Follow, Follow.following_id == User.id)
        .where(Follow.follower_id == user.id, Follow.status == FollowStatus.ACCEPTED)
        .order_by(Follow.created_at.desc())
    )
    users = list(db.scalars(stmt.limit(limit).offset(offset)))
    return [card_for(db, item, viewer) for item in users], following_count(db, user.id)


def list_directory(db: Session, viewer: User | None, query: str | None, limit: int, offset: int) -> tuple[list[UserCard], int]:
    from app.models import Profile

    stmt = select(User).join(Profile, Profile.user_id == User.id).where(User.status == UserStatus.ACTIVE)
    if viewer is None or viewer.role != UserRole.ADMIN:
        # The directory is a discovery surface, so it honours the same opt-out as search.
        stmt = stmt.where(
            or_(
                User.id.in_(select(UserSettings.user_id).where(UserSettings.discoverable.is_(True))),
                User.id == (viewer.id if viewer is not None else None),
            )
        )
    if query:
        needle = f"%{query.strip().lower()}%"
        stmt = stmt.where(
            or_(func.lower(User.username).like(needle), func.lower(Profile.display_name).like(needle))
        )
    if viewer is not None:
        stmt = stmt.where(User.id != viewer.id)
        stmt = stmt.where(
            User.id.notin_(select(Block.blocked_id).where(Block.blocker_id == viewer.id)),
            User.id.notin_(select(Block.blocker_id).where(Block.blocked_id == viewer.id)),
        )
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    users = list(db.scalars(stmt.order_by(User.created_at.desc()).limit(limit).offset(offset)))
    return [card_for(db, item, viewer) for item in users], total


def block(db: Session, blocker: User, target: User) -> None:
    if blocker.id == target.id:
        raise ValidationError("You cannot block yourself")
    existing = db.scalar(select(Block).where(Block.blocker_id == blocker.id, Block.blocked_id == target.id))
    if existing is None:
        db.add(Block(blocker_id=blocker.id, blocked_id=target.id))
    for row in db.scalars(
        select(Follow).where(
            or_(
                and_(Follow.follower_id == blocker.id, Follow.following_id == target.id),
                and_(Follow.follower_id == target.id, Follow.following_id == blocker.id),
            )
        )
    ):
        db.delete(row)
    db.flush()
    audit.record(db, action="social.block", actor_id=blocker.id, target_type="user", target_id=target.id)


def unblock(db: Session, blocker: User, target: User) -> None:
    existing = db.scalar(select(Block).where(Block.blocker_id == blocker.id, Block.blocked_id == target.id))
    if existing is None:
        raise NotFoundError("This account is not blocked")
    db.delete(existing)
    db.flush()
    audit.record(db, action="social.unblock", actor_id=blocker.id, target_type="user", target_id=target.id)


def blocked_users(db: Session, user: User) -> list[UserCard]:
    users = list(
        db.scalars(
            select(User)
            .join(Block, Block.blocked_id == User.id)
            .where(Block.blocker_id == user.id)
            .order_by(Block.created_at.desc())
        )
    )
    return [card_for(db, item, user) for item in users]


def export_data(db: Session, user: User) -> dict:
    from app.services import auth as auth_service

    profile = build_profile_out(db, user, include_birthday=True, include_gender=True)
    followers, _ = followers_of(db, user, user, 1000, 0)
    following, _ = following_of(db, user, user, 1000, 0)
    return {
        "exported_at": utcnow().isoformat(),
        "account": {
            "id": str(user.id),
            "email": user.email,
            "username": user.username,
            "role": user.role.value,
            "status": user.status.value,
            "created_at": user.created_at.isoformat(),
            "email_verified": user.email_verified,
            "two_factor_enabled": user.two_factor_enabled,
        },
        "profile": profile.model_dump(mode="json"),
        "settings": {
            "language": user.settings.language.value,
            "theme": user.settings.theme.value,
            "email_notifications": user.settings.email_notifications,
            "who_can_follow": user.settings.who_can_follow,
            "who_can_message": user.settings.who_can_message,
            "who_can_comment": user.settings.who_can_comment,
            "who_can_see_friends": user.settings.who_can_see_friends,
            "discoverable": user.settings.discoverable,
            "show_activity_status": user.settings.show_activity_status,
        },
        "followers": [card.model_dump(mode="json") for card in followers],
        "following": [card.model_dump(mode="json") for card in following],
        "sessions": [
            {
                "device_name": session.device_name,
                "ip_address": session.ip_address,
                "created_at": session.created_at.isoformat(),
                "last_used_at": session.last_used_at.isoformat() if session.last_used_at else None,
            }
            for session in auth_service.list_sessions(db, user)
        ],
    }


def deactivate_account(db: Session, user: User, password: str) -> None:
    from app.services import auth as auth_service

    if not user.has_password:
        raise ConflictError(auth_service.NO_PASSWORD_MESSAGE)
    if not verify_password(password, user.password_hash):
        raise UnauthorizedError("Password is incorrect")
    user.status = UserStatus.DEACTIVATED
    auth_service.revoke_all_sessions(db, user, reason="deactivated")
    audit.record(db, action="account.deactivated", actor_id=user.id, target_type="user", target_id=user.id)


def delete_account(db: Session, user: User, password: str, confirm: str) -> None:
    from app.services import auth as auth_service

    if not user.has_password:
        raise ConflictError(auth_service.NO_PASSWORD_MESSAGE)
    if not verify_password(password, user.password_hash):
        raise UnauthorizedError("Password is incorrect")
    if confirm.strip().lower() != user.username:
        raise ValidationError("Type your username exactly to confirm deletion")
    anonymize(db, user, reason="account_deleted")


def anonymize(db: Session, user: User, *, reason: str) -> None:
    """Erase who the account belonged to, and leave nothing that points at a person.

    Shared by the deletion screen and the data-deletion callback the outside
    provider calls, so both paths end in exactly the same state.
    """
    from app.services import auth as auth_service

    auth_service.revoke_all_sessions(db, user, reason=reason)
    # Relationships and credentials must not outlive the account: otherwise other
    # accounts keep a "deleted_xxx" user in their followers or block lists.
    for row in db.scalars(
        select(Follow).where(or_(Follow.follower_id == user.id, Follow.following_id == user.id))
    ):
        db.delete(row)
    for block_row in db.scalars(
        select(Block).where(or_(Block.blocker_id == user.id, Block.blocked_id == user.id))
    ):
        db.delete(block_row)
    for email_token in db.scalars(select(EmailToken).where(EmailToken.user_id == user.id)):
        db.delete(email_token)
    for refresh_token in db.scalars(select(RefreshToken).where(RefreshToken.user_id == user.id)):
        db.delete(refresh_token)
    for code in db.scalars(select(TwoFactorBackupCode).where(TwoFactorBackupCode.user_id == user.id)):
        db.delete(code)
    profile = user.profile
    for media_id in (profile.avatar_media_id, profile.cover_media_id):
        if media_id:
            media_service.delete_media(db, db.get(MediaFile, media_id))
    profile.avatar_media_id = None
    profile.cover_media_id = None
    anonymized = f"deleted_{str(user.id)[:8]}"
    user.username = anonymized
    user.email = f"{anonymized}@deleted.bsocial.invalid"
    user.password_hash = "!"
    user.status = UserStatus.DELETED
    user.deleted_at = utcnow()
    user.totp_secret_encrypted = None
    user.totp_enabled_at = None
    profile.display_name = "Deleted account"
    profile.bio = None
    profile.location = None
    profile.website = None
    profile.birthday = None
    db.flush()
    audit.record(db, action=f"account.{reason}", actor_id=user.id, target_type="user", target_id=user.id)
