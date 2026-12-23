"""Content containers, the shared content envelope, posts, reactions and comments.

A container owns content. Phase 2 creates one container per user; groups and pages
reuse the same table in phase 4, which is why nothing here mentions a specific owner
type beyond the container kind.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import AudienceVisibility, ContainerKind, ContainerRole, ContentType, ReactionKind
from app.models.user import enum_column

JsonType = JSON().with_variant(JSONB(), "postgresql")


class ContentContainer(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Something content can belong to: a user profile today, a group or page later."""

    __tablename__ = "content_containers"

    kind: Mapped[ContainerKind] = mapped_column(enum_column(ContainerKind, "container_kind"), nullable=False)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(80))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    __table_args__ = (
        # A person has exactly one personal container. Groups and pages are containers
        # too, and one person may own many of them, so the uniqueness is partial: it
        # applies to the personal kind only. Postgres-only by design (the project runs
        # on PostgreSQL everywhere); other dialects would read this as a plain index.
        Index(
            "uq_content_containers_user_owner",
            "owner_id",
            unique=True,
            postgresql_where=text("kind = 'user'"),
        ),
        Index("ix_content_containers_owner", "owner_id"),
    )


class ContainerMember(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Who may act inside a container, and with what role."""

    __tablename__ = "container_members"

    container_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content_containers.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[ContainerRole] = mapped_column(
        enum_column(ContainerRole, "container_role"), default=ContainerRole.MEMBER, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("container_id", "user_id", name="uq_container_members_container_user"),
        Index("ix_container_members_user", "user_id"),
    )


class Content(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """The shared envelope: everything a feed or a permission check needs."""

    __tablename__ = "content"

    container_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content_containers.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    content_type: Mapped[ContentType] = mapped_column(
        enum_column(ContentType, "content_type"), default=ContentType.POST, nullable=False
    )
    visibility: Mapped[AudienceVisibility] = mapped_column(
        enum_column(AudienceVisibility, "content_visibility"),
        default=AudienceVisibility.PUBLIC,
        nullable=False,
    )
    stream_channel: Mapped[str] = mapped_column(String(20), default="feed", nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        Index("ix_content_container_created", "container_id", "created_at"),
        Index("ix_content_author_created", "author_id", "created_at"),
        Index("ix_content_feed", "stream_channel", "created_at"),
        # The discover feed reads live content newest first and stops at a page.
        Index("ix_content_recent", "created_at", "id", postgresql_where=text("deleted_at IS NULL")),
    )


class Post(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "posts"

    content_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    background: Mapped[str | None] = mapped_column(String(40))
    link_url: Mapped[str | None] = mapped_column(String(500))
    location: Mapped[str | None] = mapped_column(String(120))
    # The sticker catalogue is files plus a manifest, not a table, so this holds a catalogue
    # id (a Unicode code point) and has nothing to point a foreign key at.
    sticker_id: Mapped[str | None] = mapped_column(String(64))
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # A post is never read without its envelope (author, container, visibility), so the
    # join is part of the read instead of one extra query per row.
    content: Mapped[Content] = relationship(lazy="joined")
    media: Mapped[list[PostMedia]] = relationship(
        back_populates="post", cascade="all, delete-orphan", order_by="PostMedia.position"
    )

    __table_args__ = (
        CheckConstraint("length(body) > 0 OR sticker_id IS NOT NULL", name="post_body_not_empty"),
    )


class PostMedia(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "post_media"

    post_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("posts.id", ondelete="CASCADE"), nullable=False
    )
    media_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_files.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    post: Mapped[Post] = relationship(back_populates="media")

    __table_args__ = (UniqueConstraint("post_id", "media_id", name="uq_post_media_post_media"),)


class Reaction(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """One reaction per user per target; targets are content or comments."""

    __tablename__ = "reactions"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    target_type: Mapped[str] = mapped_column(String(20), nullable=False)
    target_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    kind: Mapped[ReactionKind] = mapped_column(
        enum_column(ReactionKind, "reaction_kind"), default=ReactionKind.LIKE, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("user_id", "target_type", "target_id", name="uq_reactions_user_target"),
        Index("ix_reactions_target", "target_type", "target_id"),
    )


class Comment(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "comments"

    content_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("comments.id", ondelete="CASCADE")
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        Index("ix_comments_content_created", "content_id", "created_at"),
        Index("ix_comments_parent", "parent_id"),
        CheckConstraint("length(body) > 0", name="comment_body_not_empty"),
    )


class SavedPost(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "saved_posts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    content_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content.id", ondelete="CASCADE"), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("user_id", "content_id", name="uq_saved_posts_user_content"),
        # A person's saved list is their own rows, newest first.
        Index("ix_saved_posts_user_created", "user_id", "created_at"),
    )


class HiddenPost(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """A post the viewer asked not to see in their feed again."""

    __tablename__ = "hidden_posts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    content_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content.id", ondelete="CASCADE"), nullable=False
    )
    reason: Mapped[str | None] = mapped_column(String(80))

    __table_args__ = (UniqueConstraint("user_id", "content_id", name="uq_hidden_posts_user_content"),)


class Repost(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """A post somebody put on their own profile again.

    The row points at the post, not at a copy of it: a repost is the original post shown
    in a second place, so editing the original edits both, and the count on the original
    is the number of people who carried it. One person can carry a post once - that is
    what the unique constraint says.
    """

    __tablename__ = "reposts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    post_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("posts.id", ondelete="CASCADE"), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("user_id", "post_id", name="uq_reposts_user_post"),
        Index("ix_reposts_user_created", "user_id", "created_at"),
        Index("ix_reposts_post", "post_id"),
    )


def content_metadata(payload: dict[str, Any] | None) -> dict[str, Any] | None:
    """Small helper kept for future structured content metadata."""
    return payload
