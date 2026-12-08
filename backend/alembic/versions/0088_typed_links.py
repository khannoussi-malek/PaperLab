"""Typed links (M83): a paper link may carry a kind, one quote from each paper, and where it came from

Revision ID: 0088
Revises: 0087
Create Date: 2026-12-08
"""

from alembic import op

revision = "0088"
down_revision = "0087"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE paper_links
          ADD COLUMN kind text CONSTRAINT paper_links_kind CHECK (kind IN ('agrees','extends','contradicts')),
          ADD COLUMN provenance text NOT NULL DEFAULT 'human'
              CONSTRAINT paper_links_provenance CHECK (provenance IN ('human','llm','llm_edited')),
          ADD COLUMN from_quote text,
          ADD COLUMN to_quote text,
          ADD COLUMN source_id uuid REFERENCES llm_outputs(id) ON DELETE SET NULL
        """
    )


def downgrade() -> None:
    for column in ("source_id", "to_quote", "from_quote", "provenance", "kind"):
        op.execute(f"ALTER TABLE paper_links DROP COLUMN {column}")
