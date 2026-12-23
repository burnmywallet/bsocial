"""Audit trail writer."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog


def purge_expired(db: Session, *, actor_id: uuid.UUID | None = None) -> int:
    """Delete the audit rows that have aged out of the retention window.

    The database refuses to delete anything newer, so this cannot quietly shorten the
    trail; the purge itself is recorded, which is the only way an absence can be audited.
    """
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import delete, select

    from app.services import platform_settings

    days = int(platform_settings.get(db, "audit_retention_days"))
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    doomed = list(db.scalars(select(AuditLog.id).where(AuditLog.created_at < cutoff)))
    if not doomed:
        return 0
    db.execute(delete(AuditLog).where(AuditLog.id.in_(doomed)))
    db.flush()
    record(db, action="audit.purged", actor_id=actor_id, metadata={"rows": len(doomed), "days": days})
    return len(doomed)


def record(
    db: Session,
    *,
    action: str,
    actor_id: uuid.UUID | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> AuditLog:
    entry = AuditLog(
        action=action,
        actor_id=actor_id,
        target_type=target_type,
        target_id=str(target_id) if target_id is not None else None,
        metadata_json=metadata,
        ip_address=ip_address,
        user_agent=(user_agent or "")[:400] or None,
    )
    db.add(entry)
    db.flush()
    return entry
