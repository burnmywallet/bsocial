"""Stories: short-lived media or text that expires on its own."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Story(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """One story. It disappears from every read once `expires_at` passes.

    Deletion is logical for the row (an author may still want the archive later),
    but reads filter on `expires_at`, so an expired story is simply not there.

    `author_id` is the person who published it. `container_id` is the page it was
    published for, and is empty for a personal story: the audience of a personal story
    is its author's profile, while a page story belongs to the page.
    """

    __tablename__ = "stories"

    author_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    container_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content_containers.id", ondelete="CASCADE")
    )
    media_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_files.id", ondelete="SET NULL")
    )
    body: Mapped[str | None] = mapped_column(Text)
    background: Mapped[str | None] = mapped_column(String(40))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("media_id IS NOT NULL OR body IS NOT NULL", name="story_needs_content"),
        Index("ix_stories_author_expires", "author_id", "expires_at"),
        Index("ix_stories_container_expires", "container_id", "expires_at"),
        Index("ix_stories_expires", "expires_at"),
    )


class StoryView(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """One view per viewer per story; viewing twice does not duplicate it."""

    __tablename__ = "story_views"

    story_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("stories.id", ondelete="CASCADE"), nullable=False
    )
    viewer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("story_id", "viewer_id", name="uq_story_views_story_viewer"),
        Index("ix_story_views_story", "story_id"),
        # The tray asks which of the visible stories this viewer has already seen.
        Index("ix_story_views_viewer", "viewer_id"),
    )
