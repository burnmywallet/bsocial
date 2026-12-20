"""a post can be carried on somebody else's profile

One row per person per post, so the same post cannot be carried twice by the same account.
The row points at the post itself rather than a copy: an edited original stays edited
everywhere, and a deleted one stops being carried anywhere.

Rolling this back drops the reposts: everybody's profile goes back to holding only what
they wrote, and the rows are gone for good.

Revision ID: c9f2a1b8d703
Revises: a4d2c9b7f1e6
Create Date: 2026-12-20
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = 'c9f2a1b8d703'
down_revision = 'a4d2c9b7f1e6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'reposts',
        sa.Column('id', sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column('user_id', sa.Uuid(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('post_id', sa.Uuid(as_uuid=True), sa.ForeignKey('posts.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint('user_id', 'post_id', name='uq_reposts_user_post'),
    )
    op.create_index('ix_reposts_user_created', 'reposts', ['user_id', 'created_at'], unique=False)
    op.create_index('ix_reposts_post', 'reposts', ['post_id'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_reposts_post', table_name='reposts')
    op.drop_index('ix_reposts_user_created', table_name='reposts')
    op.drop_table('reposts')
