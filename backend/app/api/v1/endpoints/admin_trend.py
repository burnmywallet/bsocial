"""The owner's hand on the trend.

Every call here needs the super admin role and leaves an audit record: a weight that moves
what everybody sees is exactly the kind of action that has to be attributable afterwards.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import DbSession, SuperAdminUser
from app.schemas.common import Message
from app.services import audit
from app.services import trend as trend_service

router = APIRouter(prefix="/admin/trend", tags=["admin"])


class TrendSignalOut(BaseModel):
    id: uuid.UUID
    target_type: str
    target_id: uuid.UUID | None
    target_key: str | None
    weight: int
    reason: str
    expires_at: str
    created_by: uuid.UUID

    @classmethod
    def of(cls, row) -> TrendSignalOut:
        return cls(
            id=row.id,
            target_type=row.target_type,
            target_id=row.target_id,
            target_key=row.target_key,
            weight=row.weight,
            reason=row.reason,
            expires_at=row.expires_at.isoformat(),
            created_by=row.created_by,
        )


class TrendSetRequest(BaseModel):
    target_type: str = Field(pattern="^(post|hashtag|user)$")
    target_id: uuid.UUID | None = None
    target_key: str | None = None
    # Ranges are checked in the service so a bad weight answers 400 with the range in
    # the message, instead of a schema dump.
    weight: int
    reason: str = Field(max_length=255)
    hours: int = 72


@router.get("", response_model=list[TrendSignalOut])
def current_trend(db: DbSession, admin: SuperAdminUser) -> list[TrendSignalOut]:
    """Every weight in force right now, heaviest first."""
    return [TrendSignalOut.of(row) for row in trend_service.current(db)]


@router.post("", response_model=TrendSignalOut, status_code=201)
def set_trend(payload: TrendSetRequest, db: DbSession, admin: SuperAdminUser) -> TrendSignalOut:
    """Lift (positive) or hold down (negative) a post, a hashtag or an account."""
    signal = trend_service.set_signal(
        db,
        actor=admin,
        target_type=payload.target_type,
        target_id=payload.target_id,
        target_key=payload.target_key,
        weight=payload.weight,
        reason=payload.reason,
        hours=payload.hours,
    )
    audit.record(
        db,
        action="admin.trend.set",
        actor_id=admin.id,
        target_type=payload.target_type,
        target_id=signal.target_id or signal.id,
        metadata={
            "weight": payload.weight,
            "hours": payload.hours,
            "reason": payload.reason,
            "target_key": signal.target_key,
        },
    )
    return TrendSignalOut.of(signal)


@router.delete("/{signal_id}", response_model=Message)
def clear_trend(signal_id: uuid.UUID, db: DbSession, admin: SuperAdminUser) -> Message:
    """Take a weight off before it expires."""
    removed = trend_service.clear(db, signal_id)
    audit.record(
        db,
        action="admin.trend.clear",
        actor_id=admin.id,
        target_type="trend_signal",
        target_id=signal_id,
        metadata={"removed": removed},
    )
    return Message(message="Weight removed" if removed else "Weight was already gone")
