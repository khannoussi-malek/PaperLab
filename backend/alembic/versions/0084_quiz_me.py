"""Quiz me (M80): section read marks, quiz rounds, and the 'qa' note kind

Revision ID: 0084
Revises: 0083
Create Date: 2026-12-07
"""

from alembic import op

revision = "0084"
down_revision = "0083"
branch_labels = None
depends_on = None

OLD_KINDS = "'five_cs','summary','reconstruction','assumption','future_work','figure'"
NEW_KINDS = OLD_KINDS + ",'qa'"


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE section_reads (
            paper_id uuid NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            chunk_id uuid NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
            read_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (paper_id, chunk_id)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE quiz_rounds (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            paper_id uuid NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
            section_chunk_id uuid NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
            step text NOT NULL,
            cut boolean NOT NULL DEFAULT false,
            question_id uuid NOT NULL REFERENCES llm_outputs(id) ON DELETE CASCADE,
            answer text,
            answered_at timestamptz,
            check_id uuid REFERENCES llm_outputs(id) ON DELETE SET NULL,
            note_id uuid REFERENCES notes(id) ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX quiz_rounds_section_idx ON quiz_rounds (paper_id, section_chunk_id, created_at)")
    op.execute("ALTER TABLE notes DROP CONSTRAINT notes_kind")
    op.execute(f"ALTER TABLE notes ADD CONSTRAINT notes_kind CHECK (kind IN ({NEW_KINDS}))")


def downgrade() -> None:
    op.execute("UPDATE notes SET kind = NULL WHERE kind = 'qa'")
    op.execute("ALTER TABLE notes DROP CONSTRAINT notes_kind")
    op.execute(f"ALTER TABLE notes ADD CONSTRAINT notes_kind CHECK (kind IN ({OLD_KINDS}))")
    op.execute("DROP TABLE quiz_rounds")
    op.execute("DROP TABLE section_reads")
    op.execute("DELETE FROM llm_outputs WHERE kind IN ('quiz_question', 'quiz_check')")  # older code can't read them
