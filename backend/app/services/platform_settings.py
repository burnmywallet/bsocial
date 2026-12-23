"""Platform settings an administrator can change without a redeploy.

Only keys that something actually reads belong here: a setting that no code consults is
a fake switch, and this project does not ship those. Each key has a type, a default and a
short description, so the dashboard can render a real form and validate what it sends.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, String, Text, Uuid, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.config import settings as app_settings
from app.core.errors import ValidationError
from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class PlatformSetting(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "platform_settings"

    key: Mapped[str] = mapped_column(String(60), nullable=False, unique=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


# key -> (kind, default, description). The default is read from configuration so an
# operator's environment stays the source of truth until an admin overrides it.
DEFINITIONS: dict[str, dict[str, Any]] = {
    "registration_open": {
        "kind": "bool",
        "default": True,
        "label": "Registration open",
        "help": "When off, new accounts cannot be created; existing accounts sign in normally.",
    },
    "audit_retention_days": {
        "kind": "int",
        "default": 365,
        "label": "Audit retention (days)",
        "help": "How long the audit trail is kept. Rows newer than this cannot be deleted, and nothing can rewrite a row.",
        "min": 30,
        "max": 3650,
    },
    "require_reauth_for_sensitive_actions": {
        "kind": "bool",
        "default": False,
        "label": "Ask staff to confirm their password",
        "help": "Before deleting content, suspending an account or changing a permission, staff must prove who they are again.",
    },
    "media_max_upload_mb": {
        "kind": "int",
        "default": app_settings.media_max_upload_mb,
        "label": "Image upload limit (MB)",
        "help": "Largest image accepted by the upload endpoint.",
        "min": 1,
        "max": 64,
    },
    "post_media_limit": {
        "kind": "int",
        "default": 10,
        "label": "Attachments on one post",
        "help": "How many images or files a single post may carry. The composer and the API read this one number.",
        "min": 1,
        "max": 10,
    },
    "media_max_video_mb": {
        "kind": "int",
        "default": app_settings.media_max_video_mb,
        "label": "Video upload limit (MB)",
        "help": "Largest video accepted by the upload endpoint.",
        "min": 1,
        "max": 512,
    },
}


def _coerce(key: str, raw: str) -> Any:
    definition = DEFINITIONS[key]
    if definition["kind"] == "bool":
        return raw == "true"
    return int(raw)


def _validate(key: str, value: Any) -> str:
    definition = DEFINITIONS[key]
    if definition["kind"] == "bool":
        if not isinstance(value, bool):
            raise ValidationError(f"{definition['label']} must be true or false")
        return "true" if value else "false"
    if not isinstance(value, int) or isinstance(value, bool):
        raise ValidationError(f"{definition['label']} must be a whole number")
    if not definition["min"] <= value <= definition["max"]:
        raise ValidationError(
            f"{definition['label']} must be between {definition['min']} and {definition['max']}"
        )
    return str(value)


def values(db: Session) -> dict[str, Any]:
    """Every setting, with stored overrides applied over the defaults."""
    stored = {row.key: row.value for row in db.scalars(select(PlatformSetting))}
    return {
        key: _coerce(key, stored[key]) if key in stored else definition["default"]
        for key, definition in DEFINITIONS.items()
    }


def get(db: Session, key: str) -> Any:
    if key not in DEFINITIONS:
        raise KeyError(key)
    row = db.scalar(select(PlatformSetting).where(PlatformSetting.key == key))
    return _coerce(key, row.value) if row is not None else DEFINITIONS[key]["default"]


def update(db: Session, changes: dict[str, Any], *, actor_id: uuid.UUID) -> dict[str, Any]:
    unknown = set(changes) - set(DEFINITIONS)
    if unknown:
        raise ValidationError(f"Unknown setting: {', '.join(sorted(unknown))}")
    for key, value in changes.items():
        encoded = _validate(key, value)
        row = db.scalar(select(PlatformSetting).where(PlatformSetting.key == key))
        if row is None:
            db.add(PlatformSetting(key=key, value=encoded, updated_by=actor_id, updated_at=datetime.now().astimezone()))
        else:
            row.value = encoded
            row.updated_by = actor_id
            row.updated_at = datetime.now().astimezone()
    db.flush()
    return values(db)


def describe() -> list[dict[str, Any]]:
    return [
        {
            "key": key,
            "kind": definition["kind"],
            "label": definition["label"],
            "help": definition["help"],
            "min": definition.get("min"),
            "max": definition.get("max"),
        }
        for key, definition in DEFINITIONS.items()
    ]


__all__ = ["PlatformSetting", "DEFINITIONS", "describe", "get", "update", "values"]
