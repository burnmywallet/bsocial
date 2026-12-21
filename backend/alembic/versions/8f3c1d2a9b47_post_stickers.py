"""posts can carry a sticker

A sticker is a catalogue id, not a media row: the artwork ships with the frontend build and
the manifest lives in app/data/stickers.json, so there is nothing to point a foreign key at.
The body check becomes "words or a sticker", because a sticker on its own is a post.

Revision ID: 8f3c1d2a9b47
Revises: 38bca0238587
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from alembic.util import CommandError

revision = "8f3c1d2a9b47"
down_revision = "38bca0238587"
branch_labels = None
depends_on = None

# The constraint's real name, resolved where alembic has already established its operations
# proxy. Calling op.f() at module level looks harmless and is not: alembic imports every
# migration file just to read its revision, and `alembic heads` (and any command that builds
# the revision map) dies with "the proxy object has not yet been established".
CONSTRAINT = "ck_posts_post_body_not_empty"


def upgrade() -> None:
    op.add_column("posts", sa.Column("sticker_id", sa.String(length=64), nullable=True))
    op.drop_constraint(op.f(CONSTRAINT), "posts", type_="check")
    op.create_check_constraint(op.f(CONSTRAINT), "posts", "length(body) > 0 OR sticker_id IS NOT NULL")


def downgrade() -> None:
    """Undo the column, but never by quietly rewriting somebody's post.

    The old rule cannot represent a post whose only content is a sticker, so this stops
    before touching any data: the constraint goes, sticker-only posts are counted, and if
    there are any the migration fails with their number so an operator can decide what to
    do with them. The transaction rolls back, so a refused downgrade changes nothing.
    """
    op.drop_constraint(op.f(CONSTRAINT), "posts", type_="check")
    pending = "SELECT id, content_id FROM posts WHERE length(body) = 0 AND sticker_id IS NOT NULL"
    sticker_only = op.get_bind().execute(
        sa.text(f"SELECT count(*) FROM ({pending}) AS pending")
    ).scalar_one()
    if sticker_only:
        # CommandError rather than RuntimeError: alembic prints it as one message instead of
        # a traceback, which is what an operator needs to read at that moment.
        raise CommandError(
            f"Downgrade stopped: {sticker_only} row(s) in posts are a sticker with no text, "
            "which the pre-sticker schema cannot store. Give them text or delete them, then run "
            "the downgrade again. Nothing was changed. Find them with:\n"
            f"  {pending};"
        )
    op.create_check_constraint(op.f(CONSTRAINT), "posts", "length(body) > 0")
    op.drop_column("posts", "sticker_id")
