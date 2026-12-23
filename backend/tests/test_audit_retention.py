"""The audit trail is append-only, and only what has aged out may go."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.models import AuditLog
from tests.conftest import auth_headers, make_admin, register_user


def _row(db, *, days_old: int) -> uuid.UUID:
    """Write a row with an age, the way an old row would already be there.

    created_at is a server default, and the trigger forbids updating a row, so the age has
    to go in with the insert.
    """
    row_id = uuid.uuid4()
    db.execute(
        text(
            "INSERT INTO audit_logs (id, action, target_type, target_id, created_at, updated_at) "
            "VALUES (:id, 'test.entry', 'test', :target, :created, :created)"
        ),
        {
            "id": row_id,
            "target": str(uuid.uuid4()),
            "created": datetime.now(timezone.utc) - timedelta(days=days_old),
        },
    )
    db.commit()
    return row_id


def test_a_row_cannot_be_rewritten(client, db):
    row_id = _row(db, days_old=1)
    with pytest.raises(Exception) as failure:
        db.execute(text("UPDATE audit_logs SET action = 'changed' WHERE id = :id"), {"id": row_id})
        db.commit()
    assert "append-only" in str(failure.value)
    db.rollback()


def test_a_recent_row_cannot_be_deleted(client, db):
    row_id = _row(db, days_old=5)
    with pytest.raises(Exception) as failure:
        db.execute(text("DELETE FROM audit_logs WHERE id = :id"), {"id": row_id})
        db.commit()
    assert "retention window" in str(failure.value)
    db.rollback()


def test_the_window_is_a_setting_the_owner_controls(client, db):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])

    shown = client.get("/api/v1/admin/audit-retention", headers=auth_headers(staff["access_token"]))
    assert shown.status_code == 200, shown.text
    assert shown.json()["retention_days"] == 365

    client.patch(
        "/api/v1/admin/settings",
        json={"values": {"audit_retention_days": 90}},
        headers=auth_headers(staff["access_token"]),
    )
    again = client.get("/api/v1/admin/audit-retention", headers=auth_headers(staff["access_token"])).json()
    assert again["retention_days"] == 90


def test_purging_takes_the_old_rows_and_leaves_the_rest(client, db):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    old = _row(db, days_old=400)
    recent = _row(db, days_old=2)
    before = int(db.execute(text("SELECT count(*) FROM audit_logs")).scalar())

    purged = client.post("/api/v1/admin/audit-purge", headers=auth_headers(staff["access_token"]))

    assert purged.status_code == 200, purged.text
    # One row went and the purge wrote one row, so the count is not the measure here;
    # which rows are left is.
    assert purged.json()["rows"] <= before
    left = {row.id for row in db.query(AuditLog).all()}
    assert old not in left
    assert recent in left
    # The purge itself is a row: an absence has to be auditable too.
    assert db.query(AuditLog).filter(AuditLog.action == "audit.purged").count() >= 1


def test_purging_is_closed_to_everyone_else(client, user):
    assert client.get("/api/v1/admin/audit-retention", headers=auth_headers(user["access_token"])).status_code == 403
    assert client.post("/api/v1/admin/audit-purge", headers=auth_headers(user["access_token"])).status_code == 403
