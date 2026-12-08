"""The reading_plan_items table (M81, migration 0086): the schema, its checks and cascades, and the round trip."""

import os
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine
from test_sections import paper_with_headings

from app.models import ReadingPlanItem

pytestmark = pytest.mark.anyio
BACKEND = Path(__file__).resolve().parent.parent


def alembic(database_url: str, *args: str) -> None:
    result = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env={**os.environ, "DATABASE_URL": database_url},
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, f"alembic {' '.join(args)} failed:\n{result.stderr}"


def item_for(paper, **fields) -> ReadingPlanItem:
    values = {"kind": "background", "text": "layer normalization", "provenance": "llm", **fields}
    return ReadingPlanItem(paper_id=paper.id, **values)


async def test_an_item_gets_the_kept_state_by_default(session):
    paper, _ = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    item = item_for(paper)
    session.add(item)
    await session.flush()

    await session.refresh(item)
    assert (item.state, item.mark, item.done_at, item.ref_id, item.output_id) == ("kept", None, None, None, None)


async def test_a_bad_kind_provenance_state_or_mark_is_refused(session):
    paper, _ = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    for bad in ({"kind": "opinion"}, {"provenance": "robot"}, {"state": "maybe"}, {"mark": "later"}):
        with pytest.raises(IntegrityError):
            async with session.begin_nested():
                session.add(item_for(paper, **bad))
                await session.flush()


async def test_a_null_mark_is_allowed(session):
    paper, _ = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    session.add(item_for(paper, kind="question", text="Why?", provenance="human", mark=None))
    await session.flush()


async def test_an_item_is_deleted_with_its_paper(session):
    paper, _ = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    session.add(item_for(paper))
    await session.flush()

    await session.delete(paper)
    await session.flush()

    assert (await session.execute(select(ReadingPlanItem))).scalars().all() == []


async def test_deleting_the_reference_nulls_ref_id(session):
    paper, _ = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    ref_id = (await session.execute(text("INSERT INTO external_refs (title) VALUES ('A cited work') RETURNING id"))).scalar_one()
    item = item_for(paper, ref_id=ref_id)
    session.add(item)
    await session.flush()

    await session.execute(text("DELETE FROM external_refs WHERE id = :id"), {"id": ref_id})
    await session.refresh(item)

    assert item.ref_id is None


@pytest.fixture
async def scratch_url(database_url):
    """A throwaway database for the round trip: downgrade drops tables."""
    url = make_url(database_url)
    name = f"paperlab_plan_{uuid.uuid4().hex[:8]}"
    admin = create_async_engine(url, isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        await conn.execute(text(f'CREATE DATABASE "{name}"'))
    try:
        yield url.set(database=name)
    finally:
        async with admin.connect() as conn:
            await conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        await admin.dispose()


async def test_0086_round_trip(scratch_url):
    dsn = scratch_url.render_as_string(hide_password=False)
    alembic(dsn, "upgrade", "head")
    engine = create_async_engine(scratch_url)
    async with engine.begin() as conn:
        await conn.execute(text("INSERT INTO papers (title) VALUES ('Paper')"))
        await conn.execute(text(
            "INSERT INTO reading_plan_items (paper_id, kind, text, provenance) "
            "SELECT id, 'background', 'layer normalization', 'llm' FROM papers"
        ))  # fmt: skip
        await conn.execute(text(
            "INSERT INTO llm_outputs (paper_id, kind, content, model, prompt_version) "
            "SELECT id, 'background', '{}', 'fake', 1 FROM papers"
        ))  # fmt: skip

    alembic(dsn, "downgrade", "0085")
    async with engine.connect() as conn:
        table, outputs = (await conn.execute(text(
            "SELECT to_regclass('reading_plan_items'), (SELECT count(*) FROM llm_outputs WHERE kind = 'background')"
        ))).one()  # fmt: skip
    assert (table, outputs) == (None, 0)

    alembic(dsn, "upgrade", "head")
    async with engine.connect() as conn:
        assert await conn.scalar(text("SELECT to_regclass('reading_plan_items') IS NOT NULL")) is True
    await engine.dispose()
