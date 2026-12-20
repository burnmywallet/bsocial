"""pages can keep their content to their followers

A page had no audience of its own: `permissions` treated every page as public and the only
gate was whether the page still existed. This adds the setting, defaulting to public, which
is what every existing page already was.

Rolling this back does not touch any content row: posts, reels and stories stay exactly where
they are. What it removes is the audience selection itself, so every page becomes public
again the moment the column is gone. Re-upgrading does not bring the old settings back,
because the column is recreated with its default: a page that was followers-only comes back
public, and the team has to choose its audience again. Say that plainly before approving a
rollback.

Revision ID: a4d2c9b7f1e6
Revises: 9f2a7c4d1e83
Create Date: 2026-12-20
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = 'a4d2c9b7f1e6'
down_revision = '9f2a7c4d1e83'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # A default, not a rewrite: every page that exists was public, so filling the column
    # with PUBLIC leaves the meaning of every row exactly as it was.
    op.add_column(
        'pages',
        sa.Column(
            'privacy',
            sa.Enum('PUBLIC', 'FOLLOWERS', name='page_privacy', native_enum=False, length=32),
            nullable=False,
            server_default='PUBLIC',
        ),
    )
    op.create_index('ix_pages_privacy', 'pages', ['privacy'], unique=False)


def downgrade() -> None:
    # No content row is touched, but the audience selection is: dropping the column makes
    # every page public again, and re-upgrading recreates it with the default, so a page that
    # was followers-only comes back public. That is a visible change, not a quiet one.
    op.drop_index('ix_pages_privacy', table_name='pages')
    op.drop_column('pages', 'privacy')
