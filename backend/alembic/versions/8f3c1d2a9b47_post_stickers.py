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

revision = "8f3c1d2a9b47"
down_revision = "38bca0238587"
branch_labels = None
depends_on = None

CONSTRAINT = op.f("ck_posts_post_body_not_empty")


def upgrade() -> None:
    op.add_column("posts", sa.Column("sticker_id", sa.String(length=64), nullable=True))
    op.drop_constraint(CONSTRAINT, "posts", type_="check")
    op.create_check_constraint(CONSTRAINT, "posts", "length(body) > 0 OR sticker_id IS NOT NULL")


def downgrade() -> None:
    """Undo the column, but never by quietly rewriting somebody's post.

    The old rule cannot represent a post whose only content is a sticker, so this stops
    before touching any data: the constraint goes, sticker-only posts are counted, and if
    there are any the migration fails with their number so an operator can decide what to
    do with them. The transaction rolls back, so a refused downgrade changes nothing.
    """
    op.drop_constraint(CONSTRAINT, "posts", type_="check")
    sticker_only = op.get_bind().execute(
        sa.text("SELECT count(*) FROM posts WHERE length(body) = 0 AND sticker_id IS NOT NULL")
    ).scalar_one()
    if sticker_only:
        raise RuntimeError(
            f"Downgrade stopped: {sticker_only} row(s) in posts are a sticker with no text, "
            "which the pre-sticker schema cannot store. Give them text or delete them, then run "
            "the downgrade again. Nothing was changed."
        )
    op.create_check_constraint(CONSTRAINT, "posts", "length(body) > 0")
    op.drop_column("posts", "sticker_id")
