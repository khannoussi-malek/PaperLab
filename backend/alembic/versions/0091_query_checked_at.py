"""Query match follow-up (M91b): when a hit was checked, and a hit without an abstract is unknown, not a partial match

Revision ID: 0091
Revises: 0090
Create Date: 2026-12-17
"""

from alembic import op

revision = "0091"
down_revision = "0090"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE workspace_search_hits ADD COLUMN query_checked_at timestamptz")
    op.execute("UPDATE workspace_search_hits SET query_checked_at = now() WHERE query_match IS NOT NULL")
    # a title alone can't say a paper misses the query: live had 127k such "partial" hits on 2026-12-17
    op.execute(
        """
        UPDATE workspace_search_hits h SET query_match = NULL
          FROM external_refs r
         WHERE r.id = h.external_ref_id AND h.query_match IS FALSE AND btrim(coalesce(r.abstract, '')) = ''
        """
    )
    op.execute("DROP INDEX ix_hits_match_unchecked")
    op.execute(
        "CREATE INDEX ix_hits_match_unchecked ON workspace_search_hits (run_id) "
        "WHERE query_checked_at IS NULL AND source_method = 'database_search'"
    )
    op.execute(
        "CREATE INDEX ix_hits_match_unknown ON workspace_search_hits (external_ref_id) "
        "WHERE query_match IS NULL AND query_checked_at IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX ix_hits_match_unknown")
    op.execute("DROP INDEX ix_hits_match_unchecked")
    op.execute(
        "CREATE INDEX ix_hits_match_unchecked ON workspace_search_hits (run_id) "
        "WHERE query_match IS NULL AND source_method = 'database_search'"
    )
    op.execute("ALTER TABLE workspace_search_hits DROP COLUMN query_checked_at")
