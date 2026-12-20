"""a title for every year a person has been here

One row per person per membership year, with the wording kept beside the grant. The two
unique constraints are the rule itself: one title per year, and no title twice for the same
person. Years are counted from the account's own creation, so somebody who registers today
starts at year one instead of inheriting a calendar year they were not here for.

Rolling this back drops the grants: everybody's ladder restarts at year one, and the awards
already made are gone. Re-upgrading does not restore them, because the rows no longer exist.

Revision ID: b7e1c3d5a902
Revises: a4d2c9b7f1e6
Create Date: 2026-12-20
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = 'b7e1c3d5a902'
down_revision = 'a4d2c9b7f1e6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'user_titles',
        sa.Column('id', sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column('user_id', sa.Uuid(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('year', sa.Integer(), nullable=False),
        sa.Column('title_key', sa.String(length=64), nullable=False),
        sa.Column('title_ar', sa.String(length=120), nullable=False),
        sa.Column('title_en', sa.String(length=120), nullable=False),
        sa.Column('awarded_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint('user_id', 'year', name='uq_user_titles_user_year'),
        sa.UniqueConstraint('user_id', 'title_key', name='uq_user_titles_user_title'),
        sa.CheckConstraint('year >= 1 AND year <= 150', name='user_titles_year_in_range'),
    )
    op.create_index('ix_user_titles_user_awarded', 'user_titles', ['user_id', 'awarded_at'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_user_titles_user_awarded', table_name='user_titles')
    op.drop_table('user_titles')
