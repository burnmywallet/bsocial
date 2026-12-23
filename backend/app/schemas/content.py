"""Post, comment and feed schemas."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.enums import AudienceVisibility, ReactionKind
from app.schemas.user import MediaOut, UserCard


class StickerOut(BaseModel):
    id: str
    name: str
    group: str
    url: str


class StickerCatalogue(BaseModel):
    set: str
    licence: str
    source: str
    items: list[StickerOut]


class PostCreate(BaseModel):
    body: str = Field(default="", max_length=5000)
    visibility: AudienceVisibility = AudienceVisibility.PUBLIC
    background: str | None = Field(default=None, max_length=40)
    link_url: str | None = Field(default=None, max_length=500)
    location: str | None = Field(default=None, max_length=120)
    # The ceiling is a platform setting, checked in the service so the owner can move it.
    media_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    sticker_id: str | None = Field(default=None, max_length=64)

    @field_validator("body")
    @classmethod
    def _clean_body(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def _needs_words_or_a_sticker(self) -> PostCreate:
        # A sticker on its own is a post; anything else still needs words.
        if not self.body and not self.sticker_id:
            raise ValueError("A post needs some text")
        return self

    @field_validator("link_url")
    @classmethod
    def _http_only(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        if not value.startswith(("http://", "https://")):
            raise ValueError("Links must start with http:// or https://")
        return value


class PostUpdate(BaseModel):
    body: str | None = Field(default=None, min_length=1, max_length=5000)
    visibility: AudienceVisibility | None = None
    link_url: str | None = Field(default=None, max_length=500)
    location: str | None = Field(default=None, max_length=120)

    @field_validator("body")
    @classmethod
    def _clean_body(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A post needs some text")
        return cleaned


class PostSource(BaseModel):
    """Where a post was written. Attribution only: it never widens who may read it."""

    kind: str
    name: str
    slug: str


class PostOut(BaseModel):
    id: uuid.UUID
    body: str
    background: str | None
    link_url: str | None
    location: str | None
    visibility: AudienceVisibility
    created_at: datetime
    edited_at: datetime | None
    author: UserCard
    source: PostSource | None = None
    media: list[MediaOut]
    sticker: StickerOut | None = None
    reaction_count: int
    reaction_counts: dict[ReactionKind, int] = Field(default_factory=dict)
    comment_count: int
    my_reaction: ReactionKind | None
    saved: bool
    can_edit: bool
    can_delete: bool
    # How many profiles carry this post, and whether the reader is one of them.
    repost_count: int = 0
    reposted: bool = False
    # Set only when this entry is on a profile because somebody carried it: who carried it
    # and when, so the card can say so instead of pretending the post is theirs.
    reposted_by: UserCard | None = None
    reposted_at: datetime | None = None
    # The original is gone. The entry stays in the timeline as a tombstone, with no content
    # and nothing to react to.
    deleted: bool = False


class FeedPage(BaseModel):
    items: list[PostOut]
    next_cursor: str | None
    scope: str


class ReactionRequest(BaseModel):
    kind: ReactionKind = ReactionKind.LIKE


class ReactionSummary(BaseModel):
    reaction_count: int
    my_reaction: ReactionKind | None
    # Per-kind tallies, so a client can show what people actually picked without
    # another round trip. Only kinds that were used appear.
    reaction_counts: dict[ReactionKind, int] = Field(default_factory=dict)


class CommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    parent_id: uuid.UUID | None = None

    @field_validator("body")
    @classmethod
    def _clean_body(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A comment needs some text")
        return cleaned


class CommentUpdate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class CommentOut(BaseModel):
    id: uuid.UUID
    content_id: uuid.UUID
    parent_id: uuid.UUID | None
    body: str
    created_at: datetime
    edited_at: datetime | None
    author: UserCard
    reaction_count: int
    # Per-kind tallies, so a comment shows what people picked without another
    # round trip. Only kinds that were used appear.
    reaction_counts: dict[ReactionKind, int] = Field(default_factory=dict)
    my_reaction: ReactionKind | None
    can_edit: bool
    can_delete: bool


class CommentPage(BaseModel):
    items: list[CommentOut]
    next_cursor: str | None
