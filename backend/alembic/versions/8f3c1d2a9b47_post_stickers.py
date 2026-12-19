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
    # A sticker-only post cannot survive the old rule, so its sticker goes first.
    op.execute("UPDATE posts SET sticker_id = NULL WHERE length(body) = 0")
    op.drop_constraint(CONSTRAINT, "posts", type_="check")
    op.create_check_constraint(CONSTRAINT, "posts", "length(body) > 0")
    op.drop_column("posts", "sticker_id")
