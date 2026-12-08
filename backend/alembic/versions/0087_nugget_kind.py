"""Nuggets (M83): the 'nugget' note kind

Revision ID: 0087
Revises: 0086
Create Date: 2026-12-08
"""

from alembic import op

revision = "0087"
down_revision = "0086"
branch_labels = None
depends_on = None

OLD_KINDS = "'five_cs','summary','reconstruction','assumption','future_work','figure','qa'"
NEW_KINDS = OLD_KINDS + ",'nugget'"


def _check(kinds: str) -> None:
    op.execute("ALTER TABLE notes DROP CONSTRAINT notes_kind")
    op.execute(f"ALTER TABLE notes ADD CONSTRAINT notes_kind CHECK (kind IN ({kinds}))")


def upgrade() -> None:
    _check(NEW_KINDS)


def downgrade() -> None:
    op.execute("UPDATE notes SET kind = NULL WHERE kind = 'nugget'")  # the note stays; only its kind goes
    _check(OLD_KINDS)
