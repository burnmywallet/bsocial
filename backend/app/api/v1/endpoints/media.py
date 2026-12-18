"""Serve stored media with visibility checks."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import FileResponse

from app.api.deps import DbSession, OptionalUser
from app.core.errors import NotFoundError
from app.models import MediaFile
from app.models.enums import MediaVisibility
from app.services import media as media_service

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
    if media.visibility == MediaVisibility.PRIVATE and (viewer is None or viewer.id != media.owner_id):
        raise NotFoundError("Media not found")
    key = media.thumbnail_key if variant == "thumb" and media.thumbnail_key else media.storage_key
    path = media_service.storage.path(key)
    if not path.exists():
        raise NotFoundError("Media not found")
    if media.visibility == MediaVisibility.PRIVATE:
        cache_headers = {"cache-control": "private, no-store", "vary": "authorization"}
    else:
        cache_headers = {"cache-control": "public, max-age=31536000, immutable"}
    return FileResponse(path, media_type=media.mime_type, headers=cache_headers)
