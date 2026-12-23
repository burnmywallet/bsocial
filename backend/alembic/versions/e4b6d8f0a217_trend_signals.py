"""weight for the trend: lift or hold down a post, a hashtag or an account

Each row is one decision with a weight, a reason and an expiry. Expired rows stop counting
but stay as the record of who asked for what.

Rolling this back removes every weight: the ranking returns to plain recency, and the record
of who asked for what is gone.

Revision ID: e4b6d8f0a217
Revises: a4d2c9b7f1e6
Create Date: 2026-12-20
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = 'e4b6d8f0a217'
down_revision = 'd4b8f2a6c019'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'trend_signals',
        sa.Column('id', sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column('target_type', sa.String(length=16), nullable=False),
        sa.Column('target_id', sa.Uuid(as_uuid=True), nullable=True),
        sa.Column('target_key', sa.String(length=80), nullable=True),
        sa.Column('weight', sa.Integer(), nullable=False),
        sa.Column('reason', sa.String(length=255), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('created_by', sa.Uuid(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint('weight <> 0 AND weight >= -100 AND weight <= 100', name='trend_weight_range'),
        sa.CheckConstraint(
            "(target_type = 'hashtag' AND target_key IS NOT NULL) OR "
            "(target_type <> 'hashtag' AND target_id IS NOT NULL)",
            name='trend_target_matches_type',
        ),
    )
    op.create_index('ix_trend_target', 'trend_signals', ['target_type', 'target_id'], unique=False)
    op.create_index('ix_trend_key', 'trend_signals', ['target_type', 'target_key'], unique=False)
    op.create_index('ix_trend_expiry', 'trend_signals', ['expires_at'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_trend_expiry', table_name='trend_signals')
    op.drop_index('ix_trend_key', table_name='trend_signals')
    op.drop_index('ix_trend_target', table_name='trend_signals')
    op.drop_table('trend_signals')
