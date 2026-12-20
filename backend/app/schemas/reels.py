"""Reel schemas: create, read, feed page, share."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models.enums import AudienceVisibility, ReactionKind
from app.schemas.content import PostSource
from app.schemas.user import MediaOut, UserCard

MAX_CAPTION = 2200


class ReelCreate(BaseModel):
    media_id: uuid.UUID
    caption: str | None = Field(default=None, max_length=MAX_CAPTION)
    visibility: AudienceVisibility = AudienceVisibility.PUBLIC

    @field_validator("caption")
    @classmethod
    def _clean_caption(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ReelOut(BaseModel):
    id: uuid.UUID
    content_id: uuid.UUID
    caption: str | None
    hashtags: list[str]
    media: MediaOut | None
    visibility: AudienceVisibility
    created_at: datetime
    # The page a reel belongs to, when it was published as one. Attribution only.
    source: PostSource | None = None
    author: UserCard
    reaction_count: int
    comment_count: int
    share_count: int
    my_reaction: ReactionKind | None
    is_mine: bool
    can_edit: bool
    can_delete: bool


class ReelPage(BaseModel):
    items: list[ReelOut]
    next_cursor: str | None
    scope: str
    tag: str | None = None


class ShareOut(BaseModel):
    share_count: int
    url: str
