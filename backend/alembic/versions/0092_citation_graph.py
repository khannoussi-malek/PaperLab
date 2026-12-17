"""Find through citations (M92): graph hits, and how many of the owner's papers each hit links to

Revision ID: 0092
Revises: 0091
Create Date: 2026-12-17
"""

from alembic import op

revision = "0092"
down_revision = "0091"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE workspace_search_hits ADD COLUMN graph_links smallint")
    op.execute("ALTER TABLE workspace_search_hits DROP CONSTRAINT workspace_search_hits_source_method_check")
    op.execute(
        "ALTER TABLE workspace_search_hits ADD CONSTRAINT workspace_search_hits_source_method_check CHECK "
        "(source_method IN ('database_search', 'snowball_backward', 'snowball_forward', 'citation_graph'))"
    )


def downgrade() -> None:
    op.execute("DELETE FROM workspace_search_hits WHERE source_method = 'citation_graph'")
    op.execute("ALTER TABLE workspace_search_hits DROP CONSTRAINT workspace_search_hits_source_method_check")
    op.execute(
        "ALTER TABLE workspace_search_hits ADD CONSTRAINT workspace_search_hits_source_method_check CHECK "
        "(source_method IN ('database_search', 'snowball_backward', 'snowball_forward'))"
    )
    op.execute("ALTER TABLE workspace_search_hits DROP COLUMN graph_links")
