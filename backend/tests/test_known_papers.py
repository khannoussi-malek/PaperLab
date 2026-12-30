"""How many papers the owner added themselves a workspace's results include, and which ones they miss."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.core.search import known_papers
from app.models import Paper, workspace_papers
from app.models.references import ExternalRef
from app.models.workspace import Workspace
from app.models.workspace_search import WorkspaceSearchHit, WorkspaceSearchRun

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 12, 30, tzinfo=timezone.utc)
TAG = uuid.uuid4().hex[:8]  # external ids are unique across the database


async def _workspace(session) -> tuple[Workspace, WorkspaceSearchRun]:
    workspace = Workspace(name=f"Known {uuid.uuid4().hex[:6]}")
    session.add(workspace)
    await session.flush()
    run = WorkspaceSearchRun(
        workspace_id=workspace.id, query_text="q", sources_json=["openalex"], status="exhausted", started_at=NOW
    )
    session.add(run)
    await session.flush()
    return workspace, run


async def _own(session, workspace, title: str, **fields) -> Paper:
    paper = Paper(title=title, **fields)
    session.add(paper)
    await session.flush()
    await session.execute(workspace_papers.insert().values(workspace_id=workspace.id, paper_id=paper.id, added_at=NOW))
    return paper


async def _hit(session, run, title: str, *, paper=None, seen=NOW, **ref_fields) -> None:
    ref = ExternalRef(title=title, **ref_fields)
    session.add(ref)
    await session.flush()
    session.add(WorkspaceSearchHit(
        workspace_id=run.workspace_id, run_id=run.id, external_ref_id=ref.id, source_method="database_search",
        normalized_title=title.casefold(), first_seen_at=seen, paper_id=paper.id if paper else None,
    ))  # fmt: skip
    await session.flush()


async def test_own_papers_are_found_by_doi_openalex_id_title_or_link(session):
    workspace, run = await _workspace(session)
    await _own(session, workspace, "By DOI", doi=f"10.1000/{TAG}")
    await _own(session, workspace, "By OpenAlex", openalex_id=f"W{TAG}")
    await _own(session, workspace, "By: Title")
    linked = await _own(session, workspace, "By link")
    missed = await _own(session, workspace, "Missed")
    await _hit(session, run, "other words", doi=f"10.1000/{TAG}")
    await _hit(session, run, "more words", external_ids={"openalex": f"W{TAG}"})
    await _hit(session, run, "by title")
    await _hit(session, run, "a renamed one", paper=linked, seen=NOW + timedelta(hours=1))
    got = await known_papers.known_papers(session, workspace.id)
    assert (got["total"], got["found"]) == (5, 4)
    assert got["missed"] == [{"id": missed.id, "title": "Missed"}]


async def test_a_paper_that_came_from_the_results_proves_nothing(session):
    workspace, run = await _workspace(session)
    imported = await _own(session, workspace, "Imported from a result")
    await _hit(session, run, "imported from a result", paper=imported, seen=NOW - timedelta(days=1))
    assert await known_papers.known_papers(session, workspace.id) == {"total": 0, "found": 0, "missed": []}


async def test_another_workspaces_results_dont_count(session):
    workspace, _ = await _workspace(session)
    _, other_run = await _workspace(session)
    await _own(session, workspace, "Elsewhere", doi=f"10.1000/else{TAG}")
    await _hit(session, other_run, "elsewhere", doi=f"10.1000/else{TAG}")
    assert (await known_papers.known_papers(session, workspace.id))["found"] == 0


async def test_the_api_answers_and_an_unknown_workspace_is_404(client, session):
    workspace, _ = await _workspace(session)
    await _own(session, workspace, "Missed")
    answer = await client.get(f"/api/workspaces/{workspace.id}/search/known-papers")
    assert answer.status_code == 200 and answer.json()["total"] == 1
    assert (await client.get(f"/api/workspaces/{uuid.uuid4()}/search/known-papers")).status_code == 404
