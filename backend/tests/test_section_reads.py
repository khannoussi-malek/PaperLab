"""The reader's section read marks (M80 §2): core rules and the three routes."""

import uuid

import pytest
from sqlalchemy import func, insert, select, update
from test_sections import paper_with_headings

from app.core.papers import section_reads
from app.domain.errors import InvalidInput, NotFound
from app.models import SectionRead

pytestmark = pytest.mark.anyio

HEADINGS = ["Abstract", "1 Introduction", "2 Method", "References"]


async def mark_count(session, paper_id) -> int:
    query = select(func.count()).select_from(SectionRead).where(SectionRead.paper_id == paper_id)
    return await session.scalar(query)


async def test_set_read_marks_and_unmarks_idempotently(session):
    paper, chunks = await paper_with_headings(session, HEADINGS)

    await section_reads.set_read(session, paper.id, chunks[1].id, True)
    await section_reads.set_read(session, paper.id, chunks[1].id, True)
    assert await mark_count(session, paper.id) == 1

    await section_reads.set_read(session, paper.id, chunks[1].id, False)
    await section_reads.set_read(session, paper.id, chunks[1].id, False)
    assert await mark_count(session, paper.id) == 0


async def test_set_read_refuses_a_chunk_that_does_not_start_a_section(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction", "1 Introduction"])

    with pytest.raises(InvalidInput, match="not_a_section_start"):
        await section_reads.set_read(session, paper.id, chunks[2].id, True)


async def test_set_read_refuses_back_matter(session):
    paper, chunks = await paper_with_headings(session, HEADINGS)

    with pytest.raises(InvalidInput, match="back_matter"):
        await section_reads.set_read(session, paper.id, chunks[3].id, True)


async def test_list_reads_ignores_a_mark_that_no_longer_starts_a_section(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction", "1 Introduction"])
    await session.execute(insert(SectionRead).values(paper_id=paper.id, chunk_id=chunks[2].id))
    await session.commit()

    assert await section_reads.list_reads(session, paper.id) == set()
    assert await mark_count(session, paper.id) == 1


async def test_list_reads_of_an_unknown_paper_is_not_found(session):
    with pytest.raises(NotFound):
        await section_reads.list_reads(session, uuid.uuid4())


async def test_section_reads_api_round_trip(client, session):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    path = f"/api/papers/{paper.id}/section-reads"

    put = await client.put(f"{path}/{chunks[1].id}")
    listed = await client.get(path)
    deleted = await client.delete(f"{path}/{chunks[1].id}")
    empty = await client.get(path)

    assert put.status_code == 204
    assert listed.json() == {"chunk_ids": [str(chunks[1].id)]}
    assert deleted.status_code == 204
    assert empty.json() == {"chunk_ids": []}


async def test_section_reads_api_unknown_paper_404(client):
    path = f"/api/papers/{uuid.uuid4()}/section-reads"

    assert (await client.get(path)).status_code == 404
    assert (await client.put(f"{path}/{uuid.uuid4()}")).status_code == 404


async def test_section_reads_api_422_codes(client, session):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    path = f"/api/papers/{paper.id}/section-reads"

    back = await client.put(f"{path}/{chunks[3].id}")
    not_start = await client.put(f"{path}/{uuid.uuid4()}")

    assert back.status_code == 422
    assert back.json() == {"detail": "back_matter"}
    assert not_start.status_code == 422
    assert not_start.json() == {"detail": "not_a_section_start"}


async def test_unticking_works_after_the_section_became_back_matter(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction", "2 Method", "References"])
    await section_reads.set_read(session, paper.id, chunks[1].id, True)
    await session.execute(
        update(SectionRead).where(SectionRead.chunk_id == chunks[1].id).values(chunk_id=chunks[3].id)
    )  # as if the marked section were now the References section

    await section_reads.set_read(session, paper.id, chunks[3].id, False)

    assert (await session.scalars(select(SectionRead).where(SectionRead.paper_id == paper.id))).all() == []
