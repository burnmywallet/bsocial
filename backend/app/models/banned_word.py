"""Words the platform refuses, warns about, or sends for review."""

from __future__ import annotations

import uuid

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class BannedWord(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """One rule: a word or phrase, the language it belongs to, and what to do about it.

    `word` is stored as the owner wrote it; the matching folds both sides, so the list does
    not have to carry every spelling. The same word twice for the same language is one rule.
    """

    __tablename__ = "banned_words"

    word: Mapped[str] = mapped_column(String(120), nullable=False)
    # ar | en | any
    language: Mapped[str] = mapped_column(String(8), default="any", nullable=False)
    # block | warn | review
    action: Mapped[str] = mapped_column(String(8), default="block", nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )

    __table_args__ = (
        UniqueConstraint("word", "language", name="uq_banned_words_word_language"),
        CheckConstraint("action IN ('block', 'warn', 'review')", name="banned_words_action"),
        CheckConstraint("language IN ('ar', 'en', 'any')", name="banned_words_language"),
    )
