"""Conversations and messages.

Only participants can read or write a conversation. A block stops new messages in
both directions, and a conversation the viewer is not part of does not exist for
them: 404, never 403.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.models import Conversation, ConversationParticipant, Follow, MediaFile, Message, User
from app.models.enums import (
    ConversationKind,
    FollowStatus,
    MediaKind,
    MessageRequestStatus,
    NotificationType,
    ParticipantRole,
    UserStatus,
)
from app.services import audit
from app.services import friends as friend_service
from app.services import notifications as notification_service
from app.services import profiles as profile_service
from app.services import stickers as sticker_service

MAX_BODY = 4000
MAX_PAGE = 50


def now() -> datetime:
    return datetime.now(timezone.utc)


def _active_participant(
    db: Session, conversation_id: uuid.UUID, user_id: uuid.UUID
) -> ConversationParticipant | None:
    return db.scalar(
        select(ConversationParticipant).where(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.user_id == user_id,
            ConversationParticipant.left_at.is_(None),
        )
    )


def participant_ids(db: Session, conversation_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.scalars(
            select(ConversationParticipant.user_id).where(
                ConversationParticipant.conversation_id == conversation_id,
                ConversationParticipant.left_at.is_(None),
            )
        )
    )


def get_conversation(db: Session, conversation_id: uuid.UUID, user: User) -> Conversation:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or _active_participant(db, conversation_id, user.id) is None:
        raise NotFoundError("Conversation not found")
    # A declined request is gone for both sides; it never becomes a thread.
    if conversation.request_status == MessageRequestStatus.DECLINED:
        raise NotFoundError("Conversation not found")
    return conversation


def direct_between(db: Session, a: uuid.UUID, b: uuid.UUID) -> Conversation | None:
    """Find the existing direct conversation between two people, if any."""
    mine = select(ConversationParticipant.conversation_id).where(
        ConversationParticipant.user_id == a, ConversationParticipant.left_at.is_(None)
    )
    theirs = select(ConversationParticipant.conversation_id).where(
        ConversationParticipant.user_id == b, ConversationParticipant.left_at.is_(None)
    )
    return db.scalar(
        select(Conversation)
        .where(
            Conversation.kind == ConversationKind.DIRECT,
            Conversation.id.in_(mine),
            Conversation.id.in_(theirs),
        )
        .limit(1)
    )


def _follows(db: Session, follower_id: uuid.UUID, target_id: uuid.UUID) -> bool:
    """Whether the follower already follows the target, accepted (not pending)."""
    return (
        db.scalar(
            select(Follow.id).where(
                Follow.follower_id == follower_id,
                Follow.following_id == target_id,
                Follow.status == FollowStatus.ACCEPTED,
            )
        )
        is not None
    )


def start_direct(db: Session, user: User, target: User) -> Conversation:
    """Friends open a conversation; anyone else can only ask.

    A request is a conversation that has not been accepted yet: it carries one message,
    it is not in the recipient's inbox, and it can be accepted or declined once.
    """
    if target.id == user.id:
        raise ValidationError("You cannot message yourself")
    if target.status != UserStatus.ACTIVE:
        raise NotFoundError("Account not found")
    if profile_service.is_blocked_between(db, user.id, target.id):
        raise ForbiddenError("You cannot message this account")
    existing = direct_between(db, user.id, target.id)
    if existing is not None:
        if existing.request_status == MessageRequestStatus.DECLINED:
            raise ConflictError("That request was declined")
        if existing.request_status == MessageRequestStatus.REQUESTED and existing.requested_by != user.id:
            raise ConflictError("That person has already asked to message you")
        return existing

    friends = friend_service.are_friends(db, user.id, target.id)
    if not friends and target.settings.who_can_message == "followers" and not _follows(db, user.id, target.id):
        # The account asked to hear only from its followers. Saying so is the honest answer:
        # a silent request the other side never sees would look like a delivery failure.
        raise ForbiddenError("This account only accepts messages from its followers")
    conversation = Conversation(
        kind=ConversationKind.DIRECT,
        created_by=user.id,
        request_status=MessageRequestStatus.ACCEPTED if friends else MessageRequestStatus.REQUESTED,
        requested_by=None if friends else user.id,
    )
    db.add(conversation)
    db.flush()
    for member in (user, target):
        db.add(
            ConversationParticipant(
                conversation_id=conversation.id, user_id=member.id, role=ParticipantRole.MEMBER
            )
        )
    db.flush()
    return conversation


def create_group(db: Session, user: User, title: str, usernames: list[str]) -> Conversation:
    cleaned = (title or "").strip()
    if not cleaned:
        raise ValidationError("A group needs a title")
    members: list[User] = []
    for username in usernames:
        candidate = db.scalar(select(User).where(User.username == username.lower()))
        if candidate is None or candidate.status != UserStatus.ACTIVE:
            raise ValidationError(f"Unknown account: {username}")
        if candidate.id == user.id:
            continue
        if profile_service.is_blocked_between(db, user.id, candidate.id):
            raise ForbiddenError("You cannot add a blocked account to a group")
        if all(member.id != candidate.id for member in members):
            members.append(candidate)
    conversation = Conversation(kind=ConversationKind.GROUP, title=cleaned[:120], created_by=user.id)
    db.add(conversation)
    db.flush()
    db.add(
        ConversationParticipant(conversation_id=conversation.id, user_id=user.id, role=ParticipantRole.OWNER)
    )
    for member in members:
        db.add(
            ConversationParticipant(
                conversation_id=conversation.id, user_id=member.id, role=ParticipantRole.MEMBER
            )
        )
    db.flush()
    audit.record(
        db,
        action="messages.group_created",
        actor_id=user.id,
        target_type="conversation",
        target_id=conversation.id,
    )
    return conversation


def list_conversations(
    db: Session, user: User, *, limit: int = 20, offset: int = 0
) -> tuple[list[Conversation], int]:
    mine = select(ConversationParticipant.conversation_id).where(
        ConversationParticipant.user_id == user.id,
        ConversationParticipant.left_at.is_(None),
    )
    # A pending or declined request is not part of the ordinary inbox. The condition
    # belongs on the outer conversation, not inside the subquery: inside it, the subquery
    # reads a column of the row being filtered, so Postgres runs it once per conversation
    # in the table instead of once for the person asking.
    accepted = Conversation.request_status == MessageRequestStatus.ACCEPTED
    total = int(
        db.scalar(select(func.count()).select_from(Conversation).where(Conversation.id.in_(mine), accepted)) or 0
    )
    rows = list(
        db.scalars(
            select(Conversation)
            .where(Conversation.id.in_(mine), accepted)
            .order_by(Conversation.last_message_at.desc().nullslast(), Conversation.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
    )
    return rows, total


def list_requests(
    db: Session, user: User, *, direction: str = "incoming", limit: int = 20, offset: int = 0
) -> tuple[list[Conversation], int]:
    """Pending requests: the ones waiting on this user, or the ones this user sent."""
    if direction not in {"incoming", "outgoing"}:
        raise ValidationError("Unknown request direction")
    mine = select(ConversationParticipant.conversation_id).where(
        ConversationParticipant.user_id == user.id, ConversationParticipant.left_at.is_(None)
    )
    stmt = select(Conversation).where(
        Conversation.id.in_(mine),
        Conversation.request_status == MessageRequestStatus.REQUESTED,
    )
    if direction == "incoming":
        stmt = stmt.where(Conversation.requested_by != user.id)
    else:
        stmt = stmt.where(Conversation.requested_by == user.id)
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = list(db.scalars(stmt.order_by(Conversation.created_at.desc()).limit(limit).offset(offset)))
    return rows, total


def decide_request(db: Session, conversation: Conversation, user: User, *, accept: bool) -> Conversation:
    if conversation.request_status != MessageRequestStatus.REQUESTED:
        raise NotFoundError("Message request not found")
    if conversation.requested_by == user.id:
        raise ForbiddenError("Only the person who received the request can decide")
    if _active_participant(db, conversation.id, user.id) is None:
        raise NotFoundError("Message request not found")
    conversation.request_status = (
        MessageRequestStatus.ACCEPTED if accept else MessageRequestStatus.DECLINED
    )
    db.flush()
    audit.record(
        db,
        action="messages.request_accepted" if accept else "messages.request_declined",
        actor_id=user.id,
        target_type="conversation",
        target_id=conversation.id,
    )
    return conversation


def last_message(db: Session, conversation_id: uuid.UUID) -> Message | None:
    return db.scalar(
        select(Message)
        .where(Message.conversation_id == conversation_id, Message.deleted_at.is_(None))
        .order_by(Message.created_at.desc())
        .limit(1)
    )


def participant_for(
    db: Session, conversation_id: uuid.UUID, user_id: uuid.UUID
) -> ConversationParticipant | None:
    return _active_participant(db, conversation_id, user_id)


def unread_count(db: Session, conversation_id: uuid.UUID, participant: ConversationParticipant) -> int:
    stmt = (
        select(func.count())
        .select_from(Message)
        .where(
            Message.conversation_id == conversation_id,
            Message.deleted_at.is_(None),
            Message.sender_id != participant.user_id,
        )
    )
    if participant.last_read_at is not None:
        stmt = stmt.where(Message.created_at > participant.last_read_at)
    return int(db.scalar(stmt) or 0)


def list_messages(
    db: Session, conversation: Conversation, *, limit: int = 30, before: datetime | None = None
) -> list[Message]:
    limit = max(1, min(limit, MAX_PAGE))
    stmt = select(Message).where(Message.conversation_id == conversation.id, Message.deleted_at.is_(None))
    if before is not None:
        stmt = stmt.where(Message.created_at < before)
    rows = list(db.scalars(stmt.order_by(Message.created_at.desc()).limit(limit)))
    return list(reversed(rows))


def send_message(
    db: Session,
    user: User,
    conversation: Conversation,
    body: str,
    media_id: uuid.UUID | None,
    sticker_id: str | None = None,
    reply_to_id: uuid.UUID | None = None,
) -> Message:
    participant = _active_participant(db, conversation.id, user.id)
    if participant is None:
        raise NotFoundError("Conversation not found")
    if conversation.request_status == MessageRequestStatus.DECLINED:
        raise ForbiddenError("That request was declined")
    if conversation.request_status == MessageRequestStatus.REQUESTED:
        if conversation.requested_by != user.id:
            raise ForbiddenError("Accept the request before replying")
        if db.scalar(select(func.count()).select_from(Message).where(Message.conversation_id == conversation.id)):
            raise ConflictError("Wait for an answer before sending again")

    text = (body or "").strip()
    sticker = (sticker_id or "").strip() or None
    if sticker is not None and not sticker_service.exists(sticker):
        raise ValidationError("That sticker is not in the catalogue")
    if not text and media_id is None and sticker is None:
        raise ValidationError("A message needs some text, a file or a sticker")
    if len(text) > MAX_BODY:
        raise ValidationError(f"Messages must be {MAX_BODY} characters or fewer")
    if media_id is not None:
        media = db.get(MediaFile, media_id)
        if media is None or media.deleted_at is not None or media.owner_id != user.id:
            raise ValidationError("You can only send your own media")
        if media.kind != MediaKind.ATTACHMENT:
            raise ValidationError("That media cannot be sent in a message")

    # A direct conversation stops working the moment either side blocks the other.
    if conversation.kind == ConversationKind.DIRECT:
        for other_id in participant_ids(db, conversation.id):
            if other_id != user.id and profile_service.is_blocked_between(db, user.id, other_id):
                raise ForbiddenError("You cannot message this account")

    if reply_to_id is not None:
        # A reply may only quote a line from the same conversation: anything else would
        # be a way to read a message from a thread the sender cannot open.
        quoted = db.get(Message, reply_to_id)
        if quoted is None or quoted.deleted_at is not None or quoted.conversation_id != conversation.id:
            raise ValidationError("You can only reply to a message in this conversation")

    message = Message(
        conversation_id=conversation.id,
        sender_id=user.id,
        body=text,
        media_id=media_id,
        sticker_id=sticker,
        reply_to_id=reply_to_id,
    )
    db.add(message)
    conversation.last_message_at = now()
    participant.last_read_at = conversation.last_message_at
    db.flush()

    for other_id in participant_ids(db, conversation.id):
        if other_id == user.id:
            continue
        notification_service.notify(
            db,
            recipient_id=other_id,
            actor_id=user.id,
            kind=NotificationType.MESSAGE,
            target_type="conversation",
            target_id=conversation.id,
            payload={"excerpt": text[:120]},
        )
    return message


def mark_read(db: Session, conversation: Conversation, user: User) -> None:
    participant = _active_participant(db, conversation.id, user.id)
    if participant is None:
        raise NotFoundError("Conversation not found")
    participant.last_read_at = now()
    db.flush()


def delete_message(db: Session, message: Message, user: User) -> None:
    if message.sender_id != user.id:
        raise NotFoundError("Message not found")
    message.deleted_at = now()
    db.flush()
