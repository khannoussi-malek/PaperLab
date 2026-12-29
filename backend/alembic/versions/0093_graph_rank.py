"""Citation search rank: links to the owner's papers, counted less for papers everyone cites

Revision ID: 0093
Revises: 0092
Create Date: 2026-12-29
"""

from alembic import op

revision = "0093"
down_revision = "0092"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE workspace_search_hits ADD COLUMN graph_rank integer")


def downgrade() -> None:
    op.execute("ALTER TABLE workspace_search_hits DROP COLUMN graph_rank")
