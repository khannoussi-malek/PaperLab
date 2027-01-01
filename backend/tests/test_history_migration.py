"""Migration 0095 (M42.1): an existing library gets one person with keys, and keeps everything it had."""

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from test_invariants import alembic

from app.core.history.keys import Keys
from app.domain import person_id

pytestmark = pytest.mark.anyio

OLD_TABLES = (
    "workspaces", "papers", "workspace_papers", "notes", "note_papers",
    "workspace_search_runs", "workspace_search_hits", "search_run_eligibility",
)
A_LIBRARY = """
WITH w AS (INSERT INTO workspaces (name, research_question) VALUES ('SLR', 'Does it work?') RETURNING id),
     p AS (INSERT INTO papers (title) VALUES ('Kept') RETURNING id),
     m AS (INSERT INTO workspace_papers (workspace_id, paper_id) SELECT w.id, p.id FROM w, p),
     n AS (INSERT INTO notes (body, provenance) VALUES ('my words', 'human') RETURNING id),
     np AS (INSERT INTO note_papers (note_id, paper_id) SELECT n.id, p.id FROM n, p),
     r AS (INSERT INTO workspace_search_runs (workspace_id, query_text, sources_json, status)
           SELECT id, 'q', '[]', 'stopped' FROM w RETURNING id),
     h AS (INSERT INTO workspace_search_hits
             (workspace_id, run_id, source_method, normalized_title, stage1_status, stage1_exclude_reason, stage1_note)
           SELECT w.id, r.id, 'database_search', 'kept', 'not_relevant', 'wrong_topic', 'off topic' FROM w, r)
INSERT INTO search_run_eligibility (paper_id, search_run_id, stage2_status, stage2_exclude_reason)
SELECT p.id, r.id, 'exclude', 'no control group' FROM p, r
"""


async def rows(url, query: str) -> list[tuple]:
    engine = create_async_engine(url)
    async with engine.connect() as conn:
        found = [tuple(row) for row in await conn.execute(text(query))]
    await engine.dispose()
    return found


async def test_an_existing_library_gains_one_person_and_loses_nothing(scratch_url):
    dsn = scratch_url.render_as_string(hide_password=False)
    alembic(dsn, "upgrade", "0094")
    engine = create_async_engine(scratch_url)
    async with engine.begin() as conn:
        await conn.execute(text(A_LIBRARY))
    await engine.dispose()
    before = {t: await rows(scratch_url, f"SELECT to_jsonb({t})::text FROM {t}") for t in OLD_TABLES}
    assert all(before.values())  # every table really holds something to lose

    alembic(dsn, "upgrade", "0095")

    assert {t: await rows(scratch_url, f"SELECT to_jsonb({t})::text FROM {t}") for t in OLD_TABLES} == before
    [(own_id, name, is_self, signing, receiving)] = await rows(
        scratch_url,
        "SELECT p.person_id, name, is_self, signing, receiving FROM persons p JOIN person_keys k ON k.person = p.id",
    )
    person_id.decode(own_id)
    assert (name, is_self) == (None, True) and Keys(signing, receiving).person_id == own_id
    assert await rows(scratch_url, "SELECT count(*) FROM history_entries") == [(0,)]


async def test_0095_round_trip_gives_a_new_id(scratch_url):
    """Down and up again works, and no two installs (or two runs) share an ID."""
    dsn = scratch_url.render_as_string(hide_password=False)
    alembic(dsn, "upgrade", "head")
    first = await rows(scratch_url, "SELECT person_id FROM persons")
    alembic(dsn, "downgrade", "0094")
    assert await rows(scratch_url, "SELECT to_regclass('persons'), to_regclass('history_entries')") == [(None, None)]
    alembic(dsn, "upgrade", "head")
    second = await rows(scratch_url, "SELECT person_id FROM persons")
    assert len(first) == len(second) == 1 and first != second


async def test_there_is_only_one_local_person(scratch_url):
    alembic(scratch_url.render_as_string(hide_password=False), "upgrade", "head")
    with pytest.raises(Exception, match="uq_persons_self"):
        await rows(scratch_url, "INSERT INTO persons (person_id, is_self) VALUES ('x', true) RETURNING id")
