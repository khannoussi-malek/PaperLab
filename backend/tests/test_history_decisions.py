"""Screening decisions leave a signed history entry (M42.1 Task 4)."""

import json
from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.core.papers import papers
from app.core.search import screening, search_hits, workspace_search
from app.core.workspaces import package_import, workspace_package, workspaces
from app.domain.errors import Conflict, error_code
from app.models import HistoryEntry
from app.models.workspace_search import WorkspaceSearchRun
from app.schemas.workspace_search import HitReviewUpdate
from tests.screening_pool import make_pool
from tests.test_workspace_package_export import PDF, screened

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]


async def _entries(session, kind: str) -> list[HistoryEntry]:
    query = select(HistoryEntry).where(HistoryEntry.kind == kind).order_by(HistoryEntry.number)
    return list((await session.scalars(query)).all())


def _body(entry: HistoryEntry) -> dict:
    return json.loads(entry.signed)


async def test_a_decision_records_what_it_was_and_became(session):
    workspace, [hit] = await make_pool(session, [("a", None)])
    await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(stage1_status="relevant"))
    await search_hits.review_hit(
        session,
        hit.id,
        workspace.id,
        HitReviewUpdate(stage1_status="not_relevant", stage1_exclude_reason="wrong_topic"),
    )
    first, second = await _entries(session, "decision.first")
    assert _body(first)["content"]["status"] == "relevant"
    assert _body(first)["content"]["before"] == {"status": None, "reason": None, "note": None}
    assert _body(second)["content"]["before"]["status"] == "relevant"
    assert _body(second)["based_on"] == [str(first.id)]
    assert second.hit_id == hit.id and second.workspace_id == workspace.id


async def test_undoing_a_decision_is_recorded(session):
    workspace, [hit] = await make_pool(session, [("a", "relevant")])
    await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(stage1_status=None))
    [entry] = await _entries(session, "decision.first")
    assert _body(entry)["content"]["status"] is None
    assert _body(entry)["content"]["before"]["status"] == "relevant"


async def test_changing_only_the_priority_records_nothing(session):
    workspace, [hit] = await make_pool(session, [("a", "relevant")])
    await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(priority=3))
    assert await _entries(session, "decision.first") == []


async def test_a_bulk_decision_records_each_changed_result_once(session):
    workspace, hits = await make_pool(session, [("a", None), ("b", "relevant"), ("c", None)])
    await search_hits.bulk_review_hits(session, workspace.id, [h.id for h in hits], "relevant", None, None)
    entries = await _entries(session, "decision.first")
    assert sorted(e.hit_id for e in entries) == sorted([hits[0].id, hits[2].id])


async def test_an_accepted_suggestion_names_its_model(session):
    workspace, [hit] = await make_pool(session, [("a", None)])
    hit.suggestion, hit.suggestion_model = "include", "Ollama · qwen3:8b"
    await session.flush()
    await screening.accept_suggestions(session, workspace.id, [hit.id])
    [entry] = await _entries(session, "decision.first")
    assert _body(entry)["accepted_ai"] == hit.suggestion_model
    assert _body(entry)["seen"] == ["ai"]


async def _paper_with_pdf_and_run(session, pdf_dir):
    workspace = await workspaces.create(session, "Full text")
    paper = await papers.create_paper(session, "alpha.pdf", PDF, pdf_dir, prefill={"title": "Alpha study"})
    await workspaces.add_paper(session, workspace.id, paper.id)
    run = WorkspaceSearchRun(
        workspace_id=workspace.id, query_text="q", filters_json={}, query_overrides_json={},
        sources_json=["arxiv"], status="exhausted", started_at=datetime.now(UTC), stats_json={},
    )  # fmt: skip
    session.add(run)
    await session.flush()
    return workspace, paper, run


async def test_a_full_text_decision_is_recorded(session, pdf_dir):
    workspace, paper, run = await _paper_with_pdf_and_run(session, pdf_dir)
    await workspace_search.set_eligibility(session, workspace.id, paper.id, run.id, "include", None)
    await workspace_search.set_eligibility(session, workspace.id, paper.id, run.id, "exclude", "wrong_topic")
    first, second = await _entries(session, "decision.full_text")
    assert _body(first)["content"]["run"] == str(run.id)
    assert _body(second)["content"]["run"] == str(run.id)
    assert _body(second)["content"]["before"]["status"] == "include"
    assert second.paper_id == paper.id


async def test_a_repeated_full_text_decision_records_nothing(session, pdf_dir):
    workspace, paper, run = await _paper_with_pdf_and_run(session, pdf_dir)
    await workspace_search.set_eligibility(session, workspace.id, paper.id, run.id, "include", None)
    await workspace_search.set_eligibility(session, workspace.id, paper.id, run.id, "include", None)
    assert len(await _entries(session, "decision.full_text")) == 1


async def test_imported_decisions_say_where_they_came_from(session, pdf_dir):
    ws, _ = await screened(session, pdf_dir)
    package = (await workspace_package.export_package(session, ws.id, pdfs=True)).read()
    await workspaces.delete(session, ws.id)
    report = await package_import.import_package(session, package)
    entries = await _entries(session, "decision.first") + await _entries(session, "decision.full_text")
    assert entries and all(_body(e)["content"]["source"] == "package" for e in entries)
    imported = [e for e in entries if e.workspace_id == report.workspace_id]
    # The screened fixture holds four decided hits and two full-text verdicts.
    assert sorted(e.kind for e in imported) == (["decision.first"] * 4 + ["decision.full_text"] * 2)


async def test_a_refused_decision_records_nothing(session):
    workspace, [hit] = await make_pool(session, [("a", None)])
    workspace.read_only = True
    await session.flush()
    with pytest.raises(Conflict) as refused:
        await search_hits.bulk_review_hits(session, workspace.id, [hit.id], "relevant", None, None)
    assert error_code(refused.value) == "workspace_read_only"
    assert await _entries(session, "decision.first") == []
