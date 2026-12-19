"""profile gender visibility

Revision ID: 38bca0238587
Revises: b95c43709ee3
Create Date: 2026-12-19 12:00:00.000000+00:00
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = '38bca0238587'
down_revision = 'b95c43709ee3'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing rows keep today's behaviour: gender is shown wherever the profile
    # details are shown, which is what "public" means here. The server default
    # backfills those rows and is then dropped so the column matches the model.
    op.add_column(
        'profiles',
        sa.Column(
            'gender_visibility',
            sa.Enum('PUBLIC', 'FOLLOWERS', 'PRIVATE', name='audience_visibility', native_enum=False, length=32),
            nullable=False,
            server_default='PUBLIC',
        ),
    )
    op.alter_column('profiles', 'gender_visibility', server_default=None)


def downgrade() -> None:
    op.drop_column('profiles', 'gender_visibility')
