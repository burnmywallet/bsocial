"""the audit trail is append-only, with a retention window for the oldest rows

Two rules, enforced by the database rather than by whoever remembers them: a row is never
rewritten, and a row is never deleted while it is inside the retention window. The window
lives in the platform settings, so an owner can widen it without a migration.

Revision ID: e5c9b3d7f201
Revises: d4b8f2a6c019
Create Date: 2026-12-23
"""
from __future__ import annotations

from alembic import op

revision = "e5c9b3d7f201"
down_revision = "f6c8e0a2b419"
branch_labels = None
depends_on = None

FUNCTION = """
CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger AS $$
DECLARE
    retention_days integer;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'the audit trail is append-only: rows cannot be rewritten';
    END IF;

    -- The retention window is a platform setting. A missing row means the default, which
    -- is the same number the application ships with.
    SELECT COALESCE((SELECT value FROM platform_settings WHERE key = 'audit_retention_days')::integer, 365)
      INTO retention_days;

    IF OLD.created_at > now() - make_interval(days => retention_days) THEN
        RAISE EXCEPTION 'this audit row is inside the % day retention window', retention_days;
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;
"""

TRIGGER = """
CREATE TRIGGER audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
"""


def upgrade() -> None:
    op.execute(FUNCTION)
    op.execute(TRIGGER)


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs")
    op.execute("DROP FUNCTION IF EXISTS audit_logs_append_only()")
