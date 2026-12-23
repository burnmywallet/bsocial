"""index the three list queries the app asks on every page

The discover feed, the story tray's already-seen set and a person's saved posts each
scan a whole table and sort the result. Every one of them already describes an index
in its WHERE and ORDER BY, so this adds the three indexes and nothing else: no table,
no column, no data change, and rolling back drops them.

Revision ID: d4b8f2a6c019
Revises: c9f2a1b8d703
Create Date: 2026-12-23
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d4b8f2a6c019"
down_revision = "c9f2a1b8d703"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The discover feed reads live content newest first and stops at a page.
    op.create_index(
        "ix_content_recent",
        "content",
        ["created_at", "id"],
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    # The tray asks which of the visible stories this viewer has already seen.
    op.create_index("ix_story_views_viewer", "story_views", ["viewer_id"])
    # A person's saved list is their rows, newest first.
    op.create_index("ix_saved_posts_user_created", "saved_posts", ["user_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_saved_posts_user_created", table_name="saved_posts")
    op.drop_index("ix_story_views_viewer", table_name="story_views")
    op.drop_index("ix_content_recent", table_name="content")
