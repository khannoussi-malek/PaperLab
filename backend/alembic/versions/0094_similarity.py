"""Hits scored by how much they read like the workspace's trusted papers

Revision ID: 0094
Revises: 0093
Create Date: 2026-12-29
"""

from alembic import op

revision = "0094"
down_revision = "0093"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE workspace_search_hits ADD COLUMN similarity smallint")
    op.execute("ALTER TABLE workspaces ADD COLUMN similarity_basis text")


def downgrade() -> None:
    op.execute("ALTER TABLE workspaces DROP COLUMN similarity_basis")
    op.execute("ALTER TABLE workspace_search_hits DROP COLUMN similarity")
