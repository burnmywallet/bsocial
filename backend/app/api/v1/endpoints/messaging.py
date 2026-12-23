"""Conversations and messages over HTTP.

The websocket layer reuses the same service functions, so every rule about who may
read or write a conversation is enforced in one place.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, DbSession
from app.core.config import settings
from app.core.errors import NotFoundError
from app.core.rate_limit import enforce
from app.models import Message, User
from app.models.enums import UserStatus
from app.schemas.common import Message as MessageResponse
from app.schemas.messaging import (
    ConversationCreate,
    ConversationOut,
    ConversationPage,
    GroupCreate,
    MessageCreate,
    MessageOut,
    MessagePage,
    ReplyPreview,
)
from app.schemas.user import MediaOut
from app.services import auth as auth_service
from app.services import media as media_service
from app.services import messaging as messaging_service
from app.services import profiles as profile_service
from app.services import realtime

router = APIRouter(prefix="/conversations", tags=["messages"])


def _media(db, message) -> MediaOut | None:
    if message.media_id is None:
        return None
    from app.models import MediaFile

    media = db.get(MediaFile, message.media_id)
    if media is None or media.deleted_at is not None:
        return None
    return MediaOut(
        id=media.id,
        mime_type=media.mime_type,
        kind=media.kind.value,
        width=media.width,
        height=media.height,
        url=media_service.media_url(media) or "",
        thumbnail_url=f"/api/v1/media/{media.id}?variant=thumb" if media.thumbnail_key else None,
    )


def _reply_preview(db, message) -> ReplyPreview | None:
    """The quoted line, trimmed to something a bubble can show."""
    if not message.reply_to_id:
        return None
    quoted = db.get(Message, message.reply_to_id)
    if quoted is None or quoted.deleted_at is not None:
        return None
    author = db.get(User, quoted.sender_id)
    body = (quoted.body or "").strip().replace("\n", " ")
    excerpt = body[:120] if body else "Attachment"
    return ReplyPreview(id=quoted.id, sender_username=author.username if author else "unknown", excerpt=excerpt)


def _message_out(db, message, viewer) -> MessageOut:
    sender = db.get(User, message.sender_id)
    return MessageOut(
        id=message.id,
        conversation_id=message.conversation_id,
        sender=profile_service.card_for(db, sender, viewer),
        body=message.body,
        sticker_id=message.sticker_id,
        media=_media(db, message),
        reply_to=_reply_preview(db, message),
        created_at=message.created_at,
        is_mine=viewer is not None and message.sender_id == viewer.id,
    )


def _conversation_out(db, conversation, viewer) -> ConversationOut:
    participants = []
    for user_id in messaging_service.participant_ids(db, conversation.id):
        person = db.get(User, user_id)
        if person is not None:
            participants.append(profile_service.card_for(db, person, viewer))
    participant = messaging_service.participant_for(db, conversation.id, viewer.id)
    last = messaging_service.last_message(db, conversation.id)
    return ConversationOut(
        id=conversation.id,
        kind=conversation.kind,
        title=conversation.title,
        participants=participants,
        last_message=_message_out(db, last, viewer) if last else None,
        unread=messaging_service.unread_count(db, conversation.id, participant) if participant else 0,
        request_status=conversation.request_status,
        requested_by=conversation.requested_by,
        last_message_at=conversation.last_message_at,
        created_at=conversation.created_at,
    )


def _target(username: str, db: DbSession, viewer: User) -> User:
    target = auth_service.get_user_by_username(db, username)
    if target is None:
        raise NotFoundError("Account not found")
    if target.status != UserStatus.ACTIVE and not viewer.is_staff:
        raise NotFoundError("Account not found")
    return target


@router.get("", response_model=ConversationPage)
def list_conversations(
    db: DbSession,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
) -> ConversationPage:
    rows, total = messaging_service.list_conversations(db, user, limit=limit, offset=offset)
    return ConversationPage(
        items=[_conversation_out(db, row, user) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
        has_more=offset + len(rows) < total,
    )


@router.post("", response_model=ConversationOut, status_code=201)
def start_direct(payload: ConversationCreate, db: DbSession, user: CurrentUser) -> ConversationOut:
    target = _target(payload.username, db, user)
    conversation = messaging_service.start_direct(db, user, target)
    return _conversation_out(db, conversation, user)


@router.get("/requests", response_model=ConversationPage)
def list_requests(
    db: DbSession,
    user: CurrentUser,
    direction: Annotated[str, Query(pattern="^(incoming|outgoing)$")] = "incoming",
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ConversationPage:
    rows, total = messaging_service.list_requests(db, user, direction=direction, limit=limit, offset=offset)
    return ConversationPage(
        items=[_conversation_out(db, row, user) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
        has_more=offset + len(rows) < total,
    )


@router.post("/{conversation_id}/accept", response_model=ConversationOut)
def accept_request(conversation_id: uuid.UUID, db: DbSession, user: CurrentUser) -> ConversationOut:
    conversation = messaging_service.get_conversation(db, conversation_id, user)
    messaging_service.decide_request(db, conversation, user, accept=True)
    return _conversation_out(db, conversation, user)


@router.post("/{conversation_id}/decline", response_model=MessageResponse)
def decline_request(conversation_id: uuid.UUID, db: DbSession, user: CurrentUser) -> MessageResponse:
    conversation = messaging_service.get_conversation(db, conversation_id, user)
    messaging_service.decide_request(db, conversation, user, accept=False)
    return MessageResponse(message="Request declined")


@router.post("/groups", response_model=ConversationOut, status_code=201)
def create_group(payload: GroupCreate, db: DbSession, user: CurrentUser) -> ConversationOut:
    conversation = messaging_service.create_group(db, user, payload.title, payload.usernames)
    return _conversation_out(db, conversation, user)


@router.get("/{conversation_id}", response_model=ConversationOut)
def get_conversation(conversation_id: uuid.UUID, db: DbSession, user: CurrentUser) -> ConversationOut:
    conversation = messaging_service.get_conversation(db, conversation_id, user)
    return _conversation_out(db, conversation, user)


@router.get("/{conversation_id}/messages", response_model=MessagePage)
def list_messages(
    conversation_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=messaging_service.MAX_PAGE)] = 30,
    before: datetime | None = None,
) -> MessagePage:
    conversation = messaging_service.get_conversation(db, conversation_id, user)
    messages = messaging_service.list_messages(db, conversation, limit=limit, before=before)
    return MessagePage(items=[_message_out(db, item, user) for item in messages], has_more=len(messages) == limit)


@router.post("/{conversation_id}/messages", response_model=MessageOut, status_code=201)
async def send_message(
    conversation_id: uuid.UUID, payload: MessageCreate, db: DbSession, user: CurrentUser
) -> MessageOut:
    # Sending is cheap for the sender and expensive for the recipient; cap the rate.
    enforce(f"messages:{user.id}", limit=settings.rate_limit_messages_per_minute, window_seconds=60)
    conversation = messaging_service.get_conversation(db, conversation_id, user)
    message = messaging_service.send_message(
        db, user, conversation, payload.body, payload.media_id, payload.sticker_id, payload.reply_to_id
    )
    out = _message_out(db, message, user)
    # Live delivery to anyone with the conversation open. The socket layer reuses the
    # same service, so a message sent over HTTP and one sent over the socket are equal.
    await realtime.manager.broadcast(
        messaging_service.participant_ids(db, conversation.id),
        realtime.message_event(message, sender_id=user.id),
    )
    return out


@router.post("/{conversation_id}/read", response_model=MessageResponse)
def mark_read(conversation_id: uuid.UUID, db: DbSession, user: CurrentUser) -> MessageResponse:
    conversation = messaging_service.get_conversation(db, conversation_id, user)
    messaging_service.mark_read(db, conversation, user)
    return MessageResponse(message="Conversation marked as read")


@router.delete("/{conversation_id}/messages/{message_id}", response_model=MessageResponse)
def delete_message(
    conversation_id: uuid.UUID, message_id: uuid.UUID, db: DbSession, user: CurrentUser
) -> MessageResponse:
    conversation = messaging_service.get_conversation(db, conversation_id, user)
    from app.models import Message as MessageModel

    message = db.get(MessageModel, message_id)
    if message is None or message.conversation_id != conversation.id or message.deleted_at is not None:
        raise NotFoundError("Message not found")
    messaging_service.delete_message(db, message, user)
    return MessageResponse(message="Message deleted")


__all__ = ["router"]
