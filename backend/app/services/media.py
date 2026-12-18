"""Media validation, image processing and storage abstraction.

Bytes never enter PostgreSQL: the database stores metadata plus a storage key.
`LocalStorage` is the development backend; an S3-compatible backend implements
the same `StorageBackend` protocol for production (see docs/DECISIONS.md).
"""

from __future__ import annotations

import hashlib
import io
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from PIL import Image, UnidentifiedImageError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ValidationError
from app.models import MediaFile, User
from app.models.enums import MediaKind, MediaVisibility, ProfileVisibility

ALLOWED_SIGNATURES = {
    b"\xff\xd8\xff": "image/jpeg",
    b"\x89PNG\r\n\x1a\n": "image/png",
    b"GIF87a": "image/gif",
    b"GIF89a": "image/gif",
}

MAX_DIMENSIONS = {
    MediaKind.AVATAR: (512, 512),
    MediaKind.COVER: (1600, 600),
}
THUMB_DIMENSIONS = (128, 128)


class StorageBackend(Protocol):
    def save(self, key: str, data: bytes) -> None: ...
    def delete(self, key: str) -> None: ...
    def exists(self, key: str) -> bool: ...
    def path(self, key: str) -> Path: ...


class LocalStorage:
    """Stores files under MEDIA_ROOT, one directory per key prefix."""

    def __init__(self, root: str | Path) -> None:
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def _resolve(self, key: str) -> Path:
        target = (self.root / key).resolve()
        if not str(target).startswith(str(self.root.resolve())):
            raise ValidationError("Invalid storage key")
        return target

    def save(self, key: str, data: bytes) -> None:
        target = self._resolve(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

    def delete(self, key: str) -> None:
        target = self._resolve(key)
        if target.exists():
            target.unlink()

    def exists(self, key: str) -> bool:
        return self._resolve(key).exists()

    def path(self, key: str) -> Path:
        return self._resolve(key)


storage: StorageBackend = LocalStorage(settings.media_root)


def set_storage(backend: StorageBackend) -> None:
    global storage
    storage = backend


@dataclass
class ProcessedImage:
    data: bytes
    thumbnail: bytes
    width: int
    height: int
    mime_type: str = "image/webp"


def detect_image_mime(data: bytes) -> str:
    for signature, mime in ALLOWED_SIGNATURES.items():
        if data.startswith(signature):
            return mime
    if len(data) > 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    raise ValidationError("Unsupported image format. Use JPEG, PNG, GIF or WebP.")


def _fit(image: Image.Image, box: tuple[int, int]) -> Image.Image:
    width, height = box
    if image.width <= width and image.height <= height:
        return image
    copy = image.copy()
    copy.thumbnail(box, Image.LANCZOS)
    return copy


def process_image(data: bytes, kind: MediaKind) -> ProcessedImage:
    if not data:
        raise ValidationError("The uploaded file is empty")
    if len(data) > settings.media_max_upload_mb * 1024 * 1024:
        raise ValidationError(f"Images must be smaller than {settings.media_max_upload_mb} MB")
    detect_image_mime(data)
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(data)) as opened:
            if opened.width * opened.height > settings.media_max_image_pixels:
                raise ValidationError("Image resolution is too large")
            image = opened.convert("RGB")
    except ValidationError:
        raise
    except UnidentifiedImageError as exc:
        raise ValidationError("That file is not a readable image") from exc
    except Exception as exc:  # noqa: BLE001 - Pillow raises several decode errors
        raise ValidationError("That image could not be processed") from exc

    if kind == MediaKind.AVATAR:
        side = min(image.width, image.height)
        left = (image.width - side) // 2
        top = (image.height - side) // 2
        image = image.crop((left, top, left + side, top + side))
        image = _fit(image, MAX_DIMENSIONS[MediaKind.AVATAR])
    else:
        image = _fit(image, MAX_DIMENSIONS.get(kind, MAX_DIMENSIONS[MediaKind.COVER]))

    main_buffer = io.BytesIO()
    image.save(main_buffer, format="WEBP", quality=88, method=4)
    thumb = _fit(image, THUMB_DIMENSIONS)
    thumb_buffer = io.BytesIO()
    thumb.save(thumb_buffer, format="WEBP", quality=80, method=4)
    return ProcessedImage(
        data=main_buffer.getvalue(),
        thumbnail=thumb_buffer.getvalue(),
        width=image.width,
        height=image.height,
    )


def media_visibility_for(user: User) -> MediaVisibility:
    """Uploads inherit their owner's visibility; a private account means private media."""
    return (
        MediaVisibility.PRIVATE
        if user.profile.visibility == ProfileVisibility.PRIVATE
        else MediaVisibility.PUBLIC
    )


def media_url(media: MediaFile | None) -> str | None:
    if media is None or media.deleted_at is not None:
        return None
    return f"/api/v1/media/{media.id}"


def store_image(db: Session, user: User, data: bytes, kind: MediaKind, original_name: str | None = None) -> MediaFile:
    processed = process_image(data, kind)
    key = f"{kind.value}/{user.id}/{uuid.uuid4().hex}.webp"
    thumb_key = f"{kind.value}/{user.id}/{uuid.uuid4().hex}-thumb.webp"
    storage.save(key, processed.data)
    storage.save(thumb_key, processed.thumbnail)
    media = MediaFile(
        owner_id=user.id,
        kind=kind,
        storage_key=key,
        thumbnail_key=thumb_key,
        original_name=(original_name or "")[:255] or None,
        mime_type=processed.mime_type,
        byte_size=len(processed.data),
        width=processed.width,
        height=processed.height,
        checksum=hashlib.sha256(processed.data).hexdigest(),
        visibility=media_visibility_for(user),
    )
    db.add(media)
    db.flush()
    return media


def delete_media(db: Session, media: MediaFile | None) -> None:
    if media is None or media.deleted_at is not None:
        return
    storage.delete(media.storage_key)
    if media.thumbnail_key:
        storage.delete(media.thumbnail_key)
    media.deleted_at = datetime.now(timezone.utc)
    db.flush()
