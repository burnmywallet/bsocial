"""the words the platform refuses

A rule per word and language, with the action to take. Matching folds both sides, so the
list carries spellings, not every way somebody might type them.

Rolling this back removes the whole list: every word becomes acceptable again.

Revision ID: f6c8e0a2b419
Revises: e4b6d8f0a217
Create Date: 2026-12-20
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = 'f6c8e0a2b419'
down_revision = 'e4b6d8f0a217'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'banned_words',
        sa.Column('id', sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column('word', sa.String(length=120), nullable=False),
        sa.Column('language', sa.String(length=8), nullable=False, server_default='any'),
        sa.Column('action', sa.String(length=8), nullable=False, server_default='block'),
        sa.Column('active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_by', sa.Uuid(as_uuid=True), sa.ForeignKey('users.id', ondelete='SET NULL')),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint('word', 'language', name='uq_banned_words_word_language'),
        sa.CheckConstraint("action IN ('block', 'warn', 'review')", name='banned_words_action'),
        sa.CheckConstraint("language IN ('ar', 'en', 'any')", name='banned_words_language'),
    )


def downgrade() -> None:
    op.drop_table('banned_words')
