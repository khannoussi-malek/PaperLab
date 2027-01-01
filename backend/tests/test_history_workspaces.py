"""Workspaces keep their history (M42.1): papers joining and leaving, and the question and criteria, are recorded; a
workspace's own history goes with it, and the notes' history stays."""

import uuid

import pytest
from sqlalchemy import select
from test_workspace_package_import import _import, _package, _paper

from app.core.history import people
from app.core.history.record import check_series
from app.core.notes import notes
from app.core.papers import papers
from app.core.search import screening
from app.core.workspaces import workspaces
from app.models import HistoryEntry, HistorySeries, HistoryText, Paper, Workspace

pytestmark = pytest.mark.anyio


async def new_paper(session, title: str | None = None) -> Paper:
    paper = Paper(title=title or f"Workspace paper {uuid.uuid4().hex[:8]}", file_path="/nonexistent.pdf",
                  status="ready", page_count=3)  # fmt: skip
    session.add(paper)
    await session.commit()
    return paper


async def series_entries(session, workspace_id: uuid.UUID | None) -> list[HistoryEntry]:
    """The person's entries for one workspace (None: the notes), in order."""
    me = await people.me(session)
    query = (
        select(HistoryEntry)
        .join(HistorySeries, HistorySeries.id == HistoryEntry.series_id)
        .where(HistorySeries.person == me.id, HistorySeries.workspace_id.is_not_distinct_from(workspace_id))
        .order_by(HistoryEntry.number)
    )
    return list(await session.scalars(query))


async def kinds_of(session, workspace_id) -> list[str]:
    return [e.kind for e in await series_entries(session, workspace_id)]


async def test_adding_a_paper_twice_records_it_once(session):
    ws = await workspaces.create(session, f"Add twice {uuid.uuid4().hex[:6]}")
    paper = await new_paper(session)

    await workspaces.add_paper(session, ws.id, paper.id)
    await workspaces.add_paper(session, ws.id, paper.id)

    assert await kinds_of(session, ws.id) == ["paper.added"]


async def test_removing_a_paper_that_is_not_there_records_nothing(session):
    ws = await workspaces.create(session, f"Remove absent {uuid.uuid4().hex[:6]}")
    paper = await new_paper(session)

    await workspaces.remove_paper(session, ws.id, paper.id)
    assert await kinds_of(session, ws.id) == []

    await workspaces.add_paper(session, ws.id, paper.id)
    await workspaces.remove_paper(session, ws.id, paper.id)
    assert await kinds_of(session, ws.id) == ["paper.added", "paper.removed"]


async def test_changed_criteria_are_recorded_and_unchanged_ones_are_not(session):
    ws = await workspaces.create(session, f"Criteria {uuid.uuid4().hex[:6]}")

    await screening.set_criteria(session, ws.id, research_question="Does X?", inclusion="RCTs", exclusion="Mice")
    assert await kinds_of(session, ws.id) == ["criteria.changed"]
    assert (await series_entries(session, ws.id))[0].signed.count('"question":"Does X?"') == 1

    await screening.set_criteria(session, ws.id, research_question="Does X?", inclusion="RCTs", exclusion="Mice")
    assert await kinds_of(session, ws.id) == ["criteria.changed"]

    await screening.set_criteria(session, ws.id, research_question="Does X?", inclusion="RCTs", exclusion="")
    assert await kinds_of(session, ws.id) == ["criteria.changed", "criteria.changed"]


async def test_deleting_a_workspace_deletes_its_history_and_keeps_the_notes_history(session):
    ws = await workspaces.create(session, f"Goes {uuid.uuid4().hex[:6]}")
    paper = await new_paper(session)
    await workspaces.add_paper(session, ws.id, paper.id)
    await notes.create_paper_note(session, paper.id, "kept for ever")
    assert await kinds_of(session, ws.id) == ["paper.added"]

    await workspaces.delete(session, ws.id)

    assert await kinds_of(session, ws.id) == []
    assert await kinds_of(session, None) == ["note.created"]
    assert (await session.get(Workspace, ws.id)) is None


async def test_deleting_a_paper_keeps_the_chain_whole(session):
    ws = await workspaces.create(session, f"Chain {uuid.uuid4().hex[:6]}")
    paper = await new_paper(session)
    await workspaces.add_paper(session, ws.id, paper.id)
    await screening.set_criteria(session, ws.id, research_question="Does X?")

    await papers.delete_paper(session, paper.id)

    entries = await series_entries(session, ws.id)
    texts = {t.entry_id: t for t in await session.scalars(select(HistoryText))}
    check_series((await people.me(session)).person_id, entries, texts)
    assert [e.kind for e in entries] == ["paper.added", "criteria.changed"]


async def test_a_package_import_records_each_paper_added_and_its_criteria(session, pdf_dir):
    package = _package(papers=[_paper("p1", "Package alpha"), _paper("p2", "Package beta")])

    report = await _import(session, package)

    entries = await series_entries(session, report.workspace_id)
    assert [e.kind for e in entries] == ["paper.added", "paper.added", "criteria.changed"]
    assert all('"source":"package"' in e.signed for e in entries)
    check_series((await people.me(session)).person_id, entries, {})

