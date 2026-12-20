"""stories a page publishes

A story keeps the person who published it in `author_id`; `container_id` adds the page it was
published for. Personal stories leave it empty, so every existing row and every existing read
behaves exactly as before.

Revision ID: 9f2a7c4d1e83
Revises: c4f6a8b02d35
Create Date: 2026-12-20
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from alembic.util import CommandError

revision = '9f2a7c4d1e83'
down_revision = 'c4f6a8b02d35'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('stories', sa.Column('container_id', sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f('fk_stories_container_id_content_containers'),
        'stories',
        'content_containers',
        ['container_id'],
        ['id'],
        ondelete='CASCADE',
    )
    op.create_index('ix_stories_container_expires', 'stories', ['container_id', 'expires_at'], unique=False)


def downgrade() -> None:
    """Undo the column, but never by quietly turning a page's story into a personal one.

    A story with a container belongs to a page. Dropping the column would move it into the
    personal timeline of whoever happened to publish it, which is a silent change of author
    and audience, so this stops before touching any data: page stories are counted, and if
    there are any the migration fails with their number so an operator can decide what to do
    with them. The transaction rolls back, so a refused downgrade changes nothing.
    """
    pending = "SELECT id, author_id, container_id FROM stories WHERE container_id IS NOT NULL"
    page_stories = op.get_bind().execute(
        sa.text(f"SELECT count(*) FROM ({pending}) AS pending")
    ).scalar_one()
    if page_stories:
        # CommandError rather than RuntimeError: alembic prints it as one message instead of
        # a traceback, which is what an operator needs to read at that moment.
        raise CommandError(
            f"Downgrade stopped: {page_stories} row(s) in stories belong to a page, and the "
            "schema before this revision has nowhere to put them: dropping the column would "
            "turn them into personal stories under whoever published them. Delete them, or "
            "move them, then run the downgrade again. Nothing was changed. Find them with:\n"
            f"  {pending};"
        )
    op.drop_index('ix_stories_container_expires', table_name='stories')
    op.drop_constraint(op.f('fk_stories_container_id_content_containers'), 'stories', type_='foreignkey')
    op.drop_column('stories', 'container_id')
