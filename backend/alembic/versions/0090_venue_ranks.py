"""Best venues first (M91): venue ranking lists, each reference's venue tier, and whether a hit matches its query

Revision ID: 0090
Revises: 0089
Create Date: 2026-12-17
"""

from alembic import op

revision = "0090"
down_revision = "0089"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE venue_ranks (
            kind text NOT NULL,
            key text NOT NULL,
            tier smallint NOT NULL,
            label text NOT NULL,
            refreshed_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (kind, key)
        )
        """
    )
    op.execute("ALTER TABLE external_refs ADD COLUMN venue_tier smallint, ADD COLUMN venue_rank text")
    op.execute("ALTER TABLE workspace_search_hits ADD COLUMN query_match boolean")
    # the hourly backfill reads only the rows still to do
    op.execute("CREATE INDEX ix_external_refs_unranked ON external_refs (id) WHERE venue_tier IS NULL")
    op.execute(
        "CREATE INDEX ix_hits_match_unchecked ON workspace_search_hits (run_id) "
        "WHERE query_match IS NULL AND source_method = 'database_search'"
    )


def downgrade() -> None:
    op.execute("DROP INDEX ix_hits_match_unchecked")
    op.execute("DROP INDEX ix_external_refs_unranked")
    op.execute("ALTER TABLE workspace_search_hits DROP COLUMN query_match")
    op.execute("ALTER TABLE external_refs DROP COLUMN venue_tier, DROP COLUMN venue_rank")
    op.execute("DROP TABLE venue_ranks")
