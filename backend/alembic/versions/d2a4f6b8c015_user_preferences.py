"""the look of the app lives on the account

Two columns on the settings row: which shell to draw (auto, material, ios) and how dense
the rows are. Both have a default, so every existing account keeps exactly the look it has
now and nothing has to be backfilled.

Rolling this back drops both choices: every account returns to the default shell and the
comfortable density, and the person has to choose again.

Revision ID: d2a4f6b8c015
Revises: a4d2c9b7f1e6
Create Date: 2026-12-20
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = 'd2a4f6b8c015'
down_revision = 'a4d2c9b7f1e6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        'user_settings',
        sa.Column('platform_theme', sa.String(length=16), nullable=False, server_default='auto'),
    )
    op.add_column(
        'user_settings',
        sa.Column('density', sa.String(length=16), nullable=False, server_default='comfortable'),
    )


def downgrade() -> None:
    op.drop_column('user_settings', 'density')
    op.drop_column('user_settings', 'platform_theme')
