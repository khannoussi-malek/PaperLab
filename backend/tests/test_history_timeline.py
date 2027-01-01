"""Reading the history of a paper or a search result (M42.1 Task 8): what the timeline holds, and in what order."""

import json
import time
import uuid

import pytest
from sqlalchemy import delete, select
from test_chart_notes import make_paper

from app.core.history import timeline
from app.core.history.record import Change, record
from app.core.notes import notes
from app.core.papers import paper_events
from app.core.search import search_hits
from app.domain.errors import NotFound
from app.models import HistoryText, Note, PaperMerge
from app.models.note import note_papers
from app.models.workspace_search import SearchRunEligibility, WorkspaceSearchRun
from app.schemas.workspace_search import HitReviewUpdate
from tests.screening_pool import make_pool

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]


async def make_note(session, paper=None, *, linked=True):
    note = Note(body="a note", provenance="human")
    session.add(note)
    await session.flush()
    if linked and paper is not None:
        await session.execute(note_papers.insert().values(note_id=note.id, paper_id=paper.id))
    return note


async def note_entry(session, note, papers, body, kind="note.created"):
    content = {"papers": [str(p.id) for p in papers], "kind": None, "color": "#facc15", "provenance": "human"}
    [entry] = await record(
        session, [Change(kind, content, note_id=note.id, text=json.dumps({"body": body, "quotes": []}))]
    )
    return entry


async def test_a_paper_shows_its_entries_and_how_its_pdf_came(session):
    workspace, _ = await make_pool(session, [])
    paper = await make_paper(session)
    await record(session, [Change("paper.added", {}, workspace_id=workspace.id, paper_id=paper.id)])
    await paper_events.record(session, paper.id, "pdf_attached", {"how": "manual"})
    items = await timeline.of_paper(session, paper.id)
    pdf = next(i for i in items if i.kind == "pdf.added")
    assert (pdf.made_by, pdf.source, pdf.who, pdf.is_me, pdf.before_history) == ("person", "manual", None, False, False)
    assert {i.kind for i in items} == {"paper.added", "pdf.added"}


async def test_a_paper_shows_decisions_about_its_hits(session):
    workspace, [hit] = await make_pool(session, [("a", None)])
    paper = await make_paper(session)
    hit.paper_id = paper.id
    await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(stage1_status="relevant"))
    [item] = await timeline.of_paper(session, paper.id)
    assert (item.kind, item.status, item.workspace, item.before_history) == (
        "decision.first", "relevant", workspace.name, False,
    )  # fmt: skip


async def test_a_note_listing_the_paper_shows_its_whole_story(session):
    paper = await make_paper(session)
    note = await make_note(session, linked=False)
    await note_entry(session, note, [paper], "first words")
    await note_entry(session, note, [], "second words", kind="note.edited")
    items = await timeline.of_paper(session, paper.id)
    assert sorted(i.kind for i in items) == ["note.created", "note.edited"]


async def test_a_note_linked_to_the_paper_now_shows_its_entries(session):
    paper = await make_paper(session)
    note = await make_note(session, paper)
    await note_entry(session, note, [], "words, not listing the paper")
    [item] = await timeline.of_paper(session, paper.id)
    assert item.text == "words, not listing the paper"


async def test_entries_about_a_merged_copy_still_show(session):
    workspace, _ = await make_pool(session, [])
    kept = await make_paper(session, title="kept")
    copy = await make_paper(session, title="copy")
    copy_of_copy = await make_paper(session, title="copy of copy")
    session.add_all([
        PaperMerge(kept_id=kept.id, merged_id=copy.id, status="merged"),
        PaperMerge(kept_id=copy.id, merged_id=copy_of_copy.id, status="merged"),
    ])  # fmt: skip
    await session.flush()
    for paper in (copy, copy_of_copy):
        await record(session, [Change("paper.added", {}, workspace_id=workspace.id, paper_id=paper.id)])
    items = await timeline.of_paper(session, kept.id)
    assert [i.kind for i in items] == ["paper.added", "paper.added"]


async def test_a_paper_shows_decisions_made_before_it_was_imported(session):
    _, [hit] = await make_pool(session, [("a", "not_relevant")])
    paper = await make_paper(session)
    hit.paper_id = paper.id
    [item] = await timeline.of_paper(session, paper.id)
    assert item.before_history is True and item.at is None and item.is_me is True
    assert (item.kind, item.status, item.reason, item.made_by) == (
        "decision.first", "not_relevant", "wrong_topic", "person",
    )  # fmt: skip


async def test_a_full_text_verdict_without_an_entry_is_before_history(session):
    workspace, _ = await make_pool(session, [])
    run = await session.scalar(select(WorkspaceSearchRun).where(WorkspaceSearchRun.workspace_id == workspace.id))
    paper = await make_paper(session)
    session.add(SearchRunEligibility(paper_id=paper.id, search_run_id=run.id, stage2_status="include"))
    await session.flush()
    [item] = await timeline.of_paper(session, paper.id)
    assert (item.kind, item.status, item.workspace, item.before_history) == (
        "decision.full_text", "include", workspace.name, True,
    )  # fmt: skip


async def test_a_note_without_an_entry_shows_its_body_as_before_history(session):
    paper = await make_paper(session)
    await make_note(session, paper)
    [item] = await timeline.of_paper(session, paper.id)
    assert (item.kind, item.text, item.before_history, item.at) == ("note.created", "a note", True, None)


async def test_an_erased_note_shows_who_and_when_but_no_text(session):
    paper = await make_paper(session)
    note = await make_note(session, paper)
    entry = await note_entry(session, note, [paper], "secret words")
    [kept] = await timeline.of_paper(session, paper.id)
    assert kept.text == "secret words"
    await session.execute(delete(HistoryText).where(HistoryText.entry_id == entry.id))
    [erased] = await timeline.of_paper(session, paper.id)
    assert (erased.text, erased.at is not None, erased.is_me) == (None, True, True)


async def test_newest_first_and_before_history_last(session):
    workspace, [hit] = await make_pool(session, [("a", "relevant")])
    paper = await make_paper(session)
    hit.paper_id = paper.id
    note = await make_note(session, paper)
    await note_entry(session, note, [paper], "first")
    await note_entry(session, note, [paper], "second", kind="note.edited")
    items = await timeline.of_paper(session, paper.id)
    assert [i.kind for i in items] == ["note.edited", "note.created", "decision.first"]
    assert [i.before_history for i in items] == [False, False, True]


async def test_an_unknown_paper_is_not_found(session):
    with pytest.raises(NotFound):
        await timeline.of_paper(session, uuid.uuid4())


async def test_another_workspaces_result_is_not_found(session):
    _, [hit] = await make_pool(session, [("a", "relevant")])
    other, _ = await make_pool(session, [])
    with pytest.raises(NotFound):
        await timeline.of_hit(session, other.id, hit.id)


async def test_a_decision_from_before_history_still_shows_after_it_is_changed(session):
    workspace, [hit] = await make_pool(session, [("a", "relevant")])  # decided, with no entry
    change = HitReviewUpdate(stage1_status="not_relevant", stage1_exclude_reason="wrong_topic")
    await search_hits.review_hit(session, hit.id, workspace.id, change)
    await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(stage1_status="maybe"))
    items = await timeline.of_hit(session, workspace.id, hit.id)
    shown = [(i.status, i.before_history) for i in items]
    assert shown == [("maybe", False), ("not_relevant", False), ("relevant", True)]
    assert items[-1].at is None


async def test_an_old_notes_first_words_are_listed_as_before_history(session):
    paper = await make_paper(session)
    note = await make_note(session, paper)
    await notes.update_note(session, note.id, body="new words")
    items = await timeline.of_paper(session, paper.id)
    assert [(i.kind, i.text, i.before_history) for i in items] == [
        ("note.edited", "new words", False), ("note.before", "a note", True)
    ]


async def test_a_long_history_reads_quickly(session):
    """One paper among 20,000 decisions: the whole record is never parsed to find it."""
    workspace, _ = await make_pool(session, [])
    paper = await make_paper(session)
    many = [
        Change("decision.first", {"status": "relevant", "before": {"status": None}}, workspace_id=workspace.id,
               hit_id=uuid.uuid4())
        for _ in range(20_000)
    ]  # fmt: skip
    await record(session, [*many, Change("paper.added", {}, workspace_id=workspace.id, paper_id=paper.id)])
    start = time.monotonic()
    assert [i.kind for i in await timeline.of_paper(session, paper.id)] == ["paper.added"]
    assert time.monotonic() - start < 1  # 0.07 s on 2027-01-01
