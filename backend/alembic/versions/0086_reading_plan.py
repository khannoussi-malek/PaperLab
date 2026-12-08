"""Pass-2 reading plan (M81): the reading_plan_items table, the assumptions and questions the reader keeps

Revision ID: 0086
Revises: 0085
Create Date: 2026-12-08
"""

from alembic import op

revision = "0086"
down_revision = "0085"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE reading_plan_items (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            paper_id uuid NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            kind text NOT NULL CONSTRAINT reading_plan_items_kind
                CHECK (kind IN ('background', 'question')),
            text text NOT NULL,
            ref_id uuid REFERENCES external_refs(id) ON DELETE SET NULL,
            provenance text NOT NULL CONSTRAINT reading_plan_items_provenance
                CHECK (provenance IN ('human', 'llm', 'llm_edited')),
            state text NOT NULL DEFAULT 'kept' CONSTRAINT reading_plan_items_state
                CHECK (state IN ('suggested', 'kept')),
            mark text CONSTRAINT reading_plan_items_mark
                CHECK (mark IN ('known', 'look_up', 'skip')),
            done_at timestamptz,
            output_id uuid REFERENCES llm_outputs(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX reading_plan_items_paper_kind_idx ON reading_plan_items (paper_id, kind)")


def downgrade() -> None:
    op.execute("DROP TABLE reading_plan_items")
    op.execute("DELETE FROM llm_outputs WHERE kind = 'background'")  # older code can't read them
