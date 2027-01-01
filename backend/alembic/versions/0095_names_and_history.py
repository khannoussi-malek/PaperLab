"""Names and history (M42.1): the local person with their keys, and the signed record of changes

Revision ID: 0095
Revises: 0094
Create Date: 2027-01-01
"""

import sqlalchemy as sa

from alembic import op
from app.core.history import keys

revision = "0095"
down_revision = "0094"
branch_labels = None
depends_on = None

TABLES = [
    """CREATE TABLE persons (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        person_id text NOT NULL UNIQUE,
        name text, affiliation text, field text, orcid text,
        photo bytea,
        card_style text NOT NULL DEFAULT 'index_card'
            CHECK (card_style IN ('index_card', 'reading_pattern', 'first_page',
                                  'blueprint', 'book_cover', 'citation_graph')),
        is_self boolean NOT NULL DEFAULT false,
        replaced_by uuid REFERENCES persons(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now())""",
    "CREATE UNIQUE INDEX uq_persons_self ON persons (is_self) WHERE is_self",
    """CREATE TABLE person_keys (
        person uuid PRIMARY KEY REFERENCES persons(id) ON DELETE CASCADE,
        signing bytea NOT NULL,
        receiving text NOT NULL)""",
    """CREATE TABLE history_series (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        person uuid NOT NULL REFERENCES persons(id),
        workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
        last_number integer NOT NULL DEFAULT 0,
        last_hash bytea,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_history_series UNIQUE NULLS NOT DISTINCT (person, workspace_id))""",
    "CREATE INDEX ix_history_series_workspace_id ON history_series (workspace_id)",
    """CREATE TABLE history_entries (
        id uuid PRIMARY KEY,
        series_id uuid NOT NULL REFERENCES history_series(id) ON DELETE CASCADE,
        number integer NOT NULL,
        signed text NOT NULL,
        hash bytea NOT NULL,
        signature bytea NOT NULL,
        kind text NOT NULL,
        workspace_id uuid, paper_id uuid, hit_id uuid, note_id uuid,
        created_at timestamptz NOT NULL,
        UNIQUE (series_id, number))""",
    *(f"CREATE INDEX ix_history_entries_{c} ON history_entries ({c})" for c in ("paper_id", "hit_id", "note_id")),
    """CREATE TABLE history_texts (
        entry_id uuid PRIMARY KEY REFERENCES history_entries(id) ON DELETE CASCADE,
        salt bytea NOT NULL,
        text text NOT NULL)""",
]


def upgrade() -> None:
    for statement in TABLES:
        op.execute(statement)
    # Here and not on first use: the api and two workers would race to create the same person.
    mine = keys.generate()
    op.get_bind().execute(
        sa.text(
            "WITH me AS (INSERT INTO persons (person_id, is_self) VALUES (:person_id, true) RETURNING id)"
            " INSERT INTO person_keys (person, signing, receiving) SELECT id, :signing, :receiving FROM me"
        ),
        {"person_id": mine.person_id, "signing": mine.signing, "receiving": mine.receiving},
    )


def downgrade() -> None:
    for table in ("history_texts", "history_entries", "history_series", "person_keys", "persons"):
        op.execute(f"DROP TABLE {table}")
