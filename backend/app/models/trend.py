"""Weight the owner can put on a post, a hashtag or an account."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class TrendSignal(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """One decision to lift something or hold it down, for a while, with a reason.

    A signal is a weight and an expiry, never a flag that quietly becomes permanent: when
    it expires the ranking goes back to what it was, and the row stays as the record of who
    asked for it and why.
    """

    __tablename__ = "trend_signals"

    # post | hashtag | user
    target_type: Mapped[str] = mapped_column(String(16), nullable=False)
    # A post or a user is addressed by id; a hashtag by its lowercase name, so it can be
    # weighted before anybody has written it again.
    target_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True))
    target_key: Mapped[str | None] = mapped_column(String(80))
    weight: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )

    __table_args__ = (
        CheckConstraint("weight <> 0 AND weight >= -100 AND weight <= 100", name="trend_weight_range"),
        CheckConstraint(
            "(target_type = 'hashtag' AND target_key IS NOT NULL) OR "
            "(target_type <> 'hashtag' AND target_id IS NOT NULL)",
            name="trend_target_matches_type",
        ),
        Index("ix_trend_target", "target_type", "target_id"),
        Index("ix_trend_key", "target_type", "target_key"),
        Index("ix_trend_expiry", "expires_at"),
    )
