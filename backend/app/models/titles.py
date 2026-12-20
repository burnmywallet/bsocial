"""The title a person holds for each year they have been here."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class UserTitle(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """One title, granted to one person, for one membership year.

    The two unique constraints are the rule, not a hint: a person cannot hold two titles
    for the same year, and cannot hold the same title twice. The service awards in order,
    and the database refuses to let a bug break either promise.
    """

    __tablename__ = "user_titles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    # Membership year, counted from the day the account was created: the first year is 1.
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    title_key: Mapped[str] = mapped_column(String(64), nullable=False)
    # The wording is kept with the grant, so a later change to the catalogue cannot
    # rewrite what someone was actually given.
    title_ar: Mapped[str] = mapped_column(String(120), nullable=False)
    title_en: Mapped[str] = mapped_column(String(120), nullable=False)
    awarded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "year", name="uq_user_titles_user_year"),
        UniqueConstraint("user_id", "title_key", name="uq_user_titles_user_title"),
        CheckConstraint("year >= 1 AND year <= 150", name="user_titles_year_in_range"),
        Index("ix_user_titles_user_awarded", "user_id", "awarded_at"),
    )
