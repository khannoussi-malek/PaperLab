"""Claude's changes and background jobs' changes are labelled in the history (M42.1 Task 7)."""

import asyncio
import json

import pytest
from mcp_fixtures import *  # noqa: F403
from mcp_fixtures import call, result
from pdf_papers import TWO_LINE_QUOTE, chunked_paper
from screening_pool import make_pool
from sqlalchemy import select

from app.core.history import actor
from app.core.search import search_hits
from app.models import HistoryEntry
from app.schemas.workspace_search import HitReviewUpdate
from app.workers.settings import IngestWorkerSettings, WorkerSettings

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]


async def _bodies(session) -> list[dict]:
    rows = await session.scalars(select(HistoryEntry).order_by(HistoryEntry.number))
    return [json.loads(row.signed) for row in rows]


async def test_a_decision_made_through_claude_says_claude(session):
    workspace, [hit] = await make_pool(session, [("a", None)])
    result(await call("review_hits", workspace=workspace.name, hit_ids=[str(hit.id)], decision="relevant"))
    [body] = await _bodies(session)
    assert body["made_by"] == "claude"


@pytest.mark.xfail(strict=True, reason="notes do not write history entries yet (M42.1 notes task)")
async def test_a_note_made_through_claude_says_claude(session, tmp_path):
    paper, _, _ = await chunked_paper(session, tmp_path)
    result(await call("create_note", body="n", paper_id=str(paper.id), quoted_text=TWO_LINE_QUOTE))
    [body] = await _bodies(session)
    assert body["made_by"] == "claude" and body["kind"] == "note.created"


@pytest.mark.parametrize("worker", [WorkerSettings, IngestWorkerSettings])
async def test_work_done_by_a_job_says_automatic(session, worker):
    workspace, [hit] = await make_pool(session, [("a", None)])

    async def work():
        await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(stage1_status="relevant"))

    async def run_like_arq():
        # arq awaits on_job_start inside the task that starts the job, then runs the job in a task of its own.
        await worker.on_job_start({})
        await asyncio.create_task(work())

    await asyncio.create_task(run_like_arq())
    [body] = await _bodies(session)
    assert body["made_by"] == "automatic"


async def test_the_next_request_is_a_person_again(session):
    workspace, [hit] = await make_pool(session, [("a", None)])
    result(await call("review_hits", workspace=workspace.name, hit_ids=[str(hit.id)], decision="relevant"))
    assert actor.current() == "person"
    await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(stage1_status=None))
    assert [body["made_by"] for body in await _bodies(session)] == ["claude", "person"]
