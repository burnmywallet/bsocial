"""Pages: a shared identity for a person, a business or a creator.

A page is a `ContentContainer` of kind PAGE, exactly like a group, so membership, roles
and the capability checks are the same tables and the same code. The page row adds what a
page has that a profile does not: a category, an address, a little customization, and a
distinction between people who run the page (owner, admin, editor) and people who follow
it (plain members).

Followers are members with the MEMBER role: following is joining a page's audience. Only
the three managing roles may post as the page, which is why posting checks the role
directly instead of the generic CREATE capability.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.content import ContentContainer
from app.models.enums import PageCategory, PagePrivacy
from app.models.user import enum_column


class Page(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "pages"

    container_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("content_containers.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    slug: Mapped[str] = mapped_column(String(60), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[PageCategory] = mapped_column(
        enum_column(PageCategory, "page_category"), default=PageCategory.BUSINESS, nullable=False
    )
    # Who may read what the page publishes. A page is findable either way; this only
    # decides who sees its posts, reels and stories. See `permissions.can_view_page`.
    privacy: Mapped[PagePrivacy] = mapped_column(
        enum_column(PagePrivacy, "page_privacy"), default=PagePrivacy.PUBLIC, nullable=False
    )
    about: Mapped[str | None] = mapped_column(Text)
    website: Mapped[str | None] = mapped_column(String(200))
    location: Mapped[str | None] = mapped_column(String(120))
    accent: Mapped[str] = mapped_column(String(9), default="#8b5cf6", nullable=False)
    avatar_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_files.id", ondelete="SET NULL")
    )
    cover_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_files.id", ondelete="SET NULL")
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    container: Mapped[ContentContainer] = relationship()

    __table_args__ = (Index("ix_pages_category", "category"), Index("ix_pages_privacy", "privacy"))


__all__ = ["Page"]
