"""Serve stored media with visibility checks."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, File, Query, UploadFile
from fastapi.responses import FileResponse

from app.api.deps import CurrentUser, DbSession, OptionalUser
from app.core.config import settings
from app.core.errors import NotFoundError
from app.models import MediaFile, Post, PostMedia, Reel, Story, User
from app.models.enums import MediaKind, ProfileVisibility
from app.schemas.common import Message
from app.schemas.user import MediaOut
from app.services import media as media_service
from app.services import permissions
from app.services import profiles as profile_service
from app.services import stories as story_service

router = APIRouter(prefix="/media", tags=["media"])

MAX_ATTACHMENT_BYTES = settings.media_max_video_mb * 1024 * 1024


async def _read_attachment(file: UploadFile) -> bytes:
    """Read the upload with a hard cap so a huge body cannot exhaust memory."""
    data = await file.read(MAX_ATTACHMENT_BYTES + 1)
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise NotFoundError("That file is too large")
    return data


@router.post("/attachments", response_model=MediaOut, status_code=201)
async def upload_attachment(
    db: DbSession,
    user: CurrentUser,
    file: Annotated[UploadFile, File()],
) -> MediaOut:
    data = await file.read(MAX_ATTACHMENT_BYTES + 1)
    if len(data) > MAX_ATTACHMENT_BYTES:
        from app.core.errors import ValidationError

        raise ValidationError(f"Files must be smaller than {settings.media_max_video_mb} MB")
    media = media_service.store_attachment(db, user, data, file.filename)
    return MediaOut(
        id=media.id,
        mime_type=media.mime_type,
        kind=media.kind.value,
        width=media.width,
        height=media.height,
        url=media_service.media_url(media) or "",
        thumbnail_url=f"/api/v1/media/{media.id}?variant=thumb" if media.thumbnail_key else None,
    )


@router.delete("/attachments/{media_id}", response_model=Message)
def delete_attachment(media_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    media = db.get(MediaFile, media_id)
    # Someone else's upload does not exist for this user.
    if media is None or media.deleted_at is not None or media.owner_id != user.id:
        raise NotFoundError("Media not found")
    attached = db.query(PostMedia).filter(PostMedia.media_id == media.id).first()
    if attached is not None:
        from app.core.errors import ConflictError

        raise ConflictError("This file is attached to a post")
    from app.models import Reel

    if db.scalar(db.query(Reel).filter(Reel.media_id == media.id)) is not None:
        from app.core.errors import ConflictError

        raise ConflictError("This file is used in a reel")
    media_service.delete_media(db, media)
    return Message(message="File deleted")


@router.get("/{media_id}")
def get_media(
    media_id: uuid.UUID,
    db: DbSession,
    viewer: OptionalUser,
    variant: Annotated[str, Query(pattern="^(full|thumb)$")] = "full",
) -> FileResponse:
    media = db.get(MediaFile, media_id)
    if media is None or media.deleted_at is not None:
        raise NotFoundError("Media not found")

    # Deny by default, but what a file is still part of vouches for it: it is readable when
    # any live context lets this viewer in, so a post that is still up is not refused because
    # an older story that used the same picture has expired. A context that is gone does not
    # refuse anything either: it simply stops voting, because it no longer says who may see
    # the file. If nothing live is left the file is refused outright - never handed back to
    # its owner's profile, because deleting or expiring something must not widen access.
    #
    # An upload that was never attached to anything has no context to ask, so it keeps the
    # only audience it ever had: its owner's profile.
    owner = db.get(User, media.owner_id)

    live: list[tuple[bool, bool]] = []  # (may this viewer read it, must caches keep out)
    attached = False
    if media.kind == MediaKind.ATTACHMENT:
        for link in db.query(PostMedia).filter(PostMedia.media_id == media.id).all():
            attached = True
            post = db.get(Post, link.post_id)
            if post is None or post.content is None or post.content.deleted_at is not None:
                continue
            live.append(
                (
                    permissions.can_view_content(db, post.content, viewer),
                    # Cacheable by a shared cache only when an anonymous visitor could read it.
                    not permissions.can_view_content(db, post.content, None),
                )
            )
    for reel in db.query(Reel).filter(Reel.media_id == media.id).all():
        attached = True
        if reel.content is None or reel.content.deleted_at is not None:
            continue
        live.append(
            (
                permissions.can_view_content(db, reel.content, viewer),
                not permissions.can_view_content(db, reel.content, None),
            )
        )
    for story in db.query(Story).filter(Story.media_id == media.id).all():
        attached = True
        if story.deleted_at is not None or story.expires_at <= story_service.now():
            continue
        # A story that is still up never lets a shared cache hold the file: it expires, it
        # can be deleted, and its audience can change under a cached copy.
        live.append((story_service.can_view_story(db, story, viewer), True))

    if live:
        allowed = any(may_read for may_read, _ in live)
        restricted = any(must_stay_private for _, must_stay_private in live)
    elif attached:
        # Everything this file belonged to is gone. Nothing vouches for it any more.
        allowed = False
        restricted = True
    else:
        # An unattached upload follows its owner's profile, which is all it ever had.
        allowed = owner is not None and profile_service.can_view_profile(db, owner, viewer)
        restricted = owner is None or owner.profile.visibility != ProfileVisibility.PUBLIC
    if not allowed:
        raise NotFoundError("Media not found")

    key = media.thumbnail_key if variant == "thumb" and media.thumbnail_key else media.storage_key
    path = media_service.storage.path(key)
    if not path.exists():
        raise NotFoundError("Media not found")

    cache_control = "private, no-store, max-age=0" if restricted else "public, max-age=31536000, immutable"
    return FileResponse(path, media_type=media.mime_type, headers={"cache-control": cache_control})
