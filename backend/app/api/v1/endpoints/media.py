"""Serve stored media with visibility checks."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import FileResponse

from app.api.deps import DbSession, OptionalUser
from app.core.errors import NotFoundError
from app.models import MediaFile, User
from app.models.enums import ProfileVisibility
from app.services import media as media_service
from app.services import profiles as profile_service

router = APIRouter(prefix="/media", tags=["media"])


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

    # Deny by default: media is served only when the viewer may see the owner's
    # profile. A private account's photo is as private as the profile itself, and a
    # block cuts access in both directions.
    owner = db.get(User, media.owner_id)
    if owner is None or not profile_service.can_view_profile(db, owner, viewer):
        raise NotFoundError("Media not found")

    key = media.thumbnail_key if variant == "thumb" and media.thumbnail_key else media.storage_key
    path = media_service.storage.path(key)
    if not path.exists():
        raise NotFoundError("Media not found")

    is_public = owner.profile.visibility == ProfileVisibility.PUBLIC
    cache_control = "public, max-age=31536000, immutable" if is_public else "private, no-store, max-age=0"
    return FileResponse(path, media_type=media.mime_type, headers={"cache-control": cache_control})
