"""Pass-1 marks (M81): the paper_marks table, one row per AI-suggested sentence

Revision ID: 0085
Revises: 0084
Create Date: 2026-12-08
"""

from alembic import op

revision = "0085"
down_revision = "0084"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE paper_marks (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            paper_id uuid NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            chunk_id uuid NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
            section_chunk_id uuid NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
            category text NOT NULL CONSTRAINT paper_marks_category
                CHECK (category IN ('question', 'claim', 'evidence', 'assumption')),
            quote text NOT NULL,
            page integer NOT NULL,
            bbox jsonb NOT NULL,
            state text NOT NULL DEFAULT 'suggested' CONSTRAINT paper_marks_state
                CHECK (state IN ('suggested', 'kept', 'dropped')),
            recoloured boolean NOT NULL DEFAULT false,
            output_id uuid REFERENCES llm_outputs(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            decided_at timestamptz
        )
        """
    )
    op.execute("CREATE INDEX paper_marks_paper_state_idx ON paper_marks (paper_id, state)")


def downgrade() -> None:
    op.execute("DROP TABLE paper_marks")
    op.execute("DELETE FROM llm_outputs WHERE kind = 'marks'")  # older code can't read them
