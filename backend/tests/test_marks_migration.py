"""The paper_marks table (M81, migration 0085): the schema, its checks and cascades, and the round trip."""

import os
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from test_sections import paper_with_headings

from app.models import PaperMark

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


def mark_for(paper, chunk, **fields) -> PaperMark:
    values = {"category": "claim", "quote": "The method reduces the error by a third", **fields}
    return PaperMark(paper_id=paper.id, chunk_id=chunk.id, section_chunk_id=chunk.id, page=1, bbox=[[0, 0, 1, 1]], **values)


async def test_a_mark_gets_the_suggested_state_by_default(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    mark = mark_for(paper, chunks[1])
    session.add(mark)
    await session.flush()

    await session.refresh(mark)
    assert (mark.state, mark.recoloured, mark.decided_at, mark.output_id) == ("suggested", False, None, None)


async def test_a_bad_category_or_state_is_refused(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    for bad in ({"category": "opinion"}, {"state": "maybe"}):
        with pytest.raises(IntegrityError):
            async with session.begin_nested():
                session.add(mark_for(paper, chunks[1], **bad))
                await session.flush()


async def test_a_mark_is_deleted_with_its_chunk(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    session.add(mark_for(paper, chunks[1]))
    await session.flush()

    await session.delete(chunks[1])
    await session.flush()

    assert (await session.execute(select(PaperMark))).scalars().all() == []


@pytest.fixture
async def scratch_url(database_url):
    """A throwaway database for the round trip: downgrade drops tables."""
    url = make_url(database_url)
    name = f"paperlab_marks_{uuid.uuid4().hex[:8]}"
    admin = create_async_engine(url, isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        await conn.execute(text(f'CREATE DATABASE "{name}"'))
    try:
        yield url.set(database=name)
    finally:
        async with admin.connect() as conn:
            await conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        await admin.dispose()


async def test_0085_round_trip(scratch_url):
    dsn = scratch_url.render_as_string(hide_password=False)
    alembic(dsn, "upgrade", "head")
    engine = create_async_engine(scratch_url)
    async with engine.begin() as conn:
        await conn.execute(text("INSERT INTO papers (title) VALUES ('Paper')"))
        await conn.execute(text(
            "INSERT INTO llm_outputs (paper_id, kind, content, model, prompt_version) "
            "SELECT id, 'marks', '{}', 'fake', 1 FROM papers"
        ))  # fmt: skip

    alembic(dsn, "downgrade", "0084")
    async with engine.connect() as conn:
        table, marks = (await conn.execute(text(
            "SELECT to_regclass('paper_marks'), (SELECT count(*) FROM llm_outputs WHERE kind = 'marks')"
        ))).one()  # fmt: skip
    assert (table, marks) == (None, 0)

    alembic(dsn, "upgrade", "head")
    async with engine.connect() as conn:
        assert await conn.scalar(text("SELECT to_regclass('paper_marks') IS NOT NULL")) is True
    await engine.dispose()
