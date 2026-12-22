"""messages can carry a sticker

Same rule as posts: a sticker is a catalogue id, not a media row, so there is nothing to
point a foreign key at. A message must now carry something, whether words, a file or a
sticker, which the service already enforced and the database did not.

Revision ID: b2d4f6a8c011
Revises: 8f3c1d2a9b47
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from alembic.util import CommandError

revision = "b2d4f6a8c011"
down_revision = "8f3c1d2a9b47"
branch_labels = None
depends_on = None

# Resolved inside the migration, not at import: alembic imports every migration file to
# read its revision, and op.f() outside a migration run has no operations proxy to bind to,
# which is what made `alembic heads` fail.
CONSTRAINT = "ck_messages_message_not_empty"


def upgrade() -> None:
    op.add_column("messages", sa.Column("sticker_id", sa.String(length=64), nullable=True))
    op.create_check_constraint(
        op.f(CONSTRAINT),
        "messages",
        "length(body) > 0 OR media_id IS NOT NULL OR sticker_id IS NOT NULL",
    )


def downgrade() -> None:
    """Refuse rather than delete somebody's sticker message.

    The older schema has nowhere to keep a message that is only a sticker, so this counts
    them first and stops with the number, leaving the database untouched.
    """
    op.drop_constraint(op.f(CONSTRAINT), "messages", type_="check")
    pending = (
        "SELECT id FROM messages "
        "WHERE length(body) = 0 AND media_id IS NULL AND sticker_id IS NOT NULL"
    )
    sticker_only = op.get_bind().execute(
        sa.text(f"SELECT count(*) FROM ({pending}) AS pending")
    ).scalar_one()
    if sticker_only:
        raise CommandError(
            f"Downgrade stopped: {sticker_only} message(s) are a sticker with no text and no file, "
            "which the pre-sticker schema cannot store. Delete them or give them text, then run the "
            "downgrade again. Nothing was changed. Find them with:\n"
            f"  {pending};"
        )
    op.drop_column("messages", "sticker_id")
