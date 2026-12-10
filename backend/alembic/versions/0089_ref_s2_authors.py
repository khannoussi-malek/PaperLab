"""Reference author ids (M86): a reference keeps Semantic Scholar's author ids, so key authors count by person

Revision ID: 0089
Revises: 0088
Create Date: 2026-12-10
"""

from alembic import op

revision = "0089"
down_revision = "0088"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE external_refs ADD COLUMN s2_authors jsonb NOT NULL DEFAULT '[]'")


def downgrade() -> None:
    op.execute("ALTER TABLE external_refs DROP COLUMN s2_authors")
