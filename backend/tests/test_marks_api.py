"""The pass-1 marks API (M81 §2): the streamed run per section, the paper's marks, keep/drop/recolour per mark."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import time
import uuid
from contextlib import asynccontextmanager

import pytest
from conftest import parse_sse
from test_briefs_api import HEADINGS
from test_sections import paper_with_headings

from app.api import marks as marks_api
from app.api.deps import resolve_check_llm
from app.core.papers import marks
from app.providers.base import LLMError
from app.providers.llm_fake import FakeLLM

pytestmark = pytest.mark.anyio

# 18 words each, unique to their section, so no sentence repeats: a claim (words 1-8) and an evidence line (9-16).
TEXTS = [" ".join(f"s{i}w{j}" for j in range(18)) + "." for i in range(4)]
MARK_KEYS = {"id", "category", "quote", "page", "bbox", "chunk_id", "section_chunk_id", "state", "recoloured"}


@pytest.fixture(autouse=True)
def no_run_left_running():
    yield
    marks_api._running.clear()


@pytest.fixture
def marks_llm(app, session, monkeypatch, fake_llm):
    """The run's saves in the test transaction, and the fake model answering the marks prompt."""

    @asynccontextmanager
    async def test_session():
        yield session

    monkeypatch.setattr(marks_api, "SessionLocal", test_session)
    return fake_llm


async def paper_with_text(session):
    return await paper_with_headings(session, HEADINGS, texts=TEXTS)


def run(client, paper_id):
    return client.post(f"/api/papers/{paper_id}/marks/run", json={})


async def all_marks(client, paper_id):
    return (await client.get(f"/api/papers/{paper_id}/marks")).json()["marks"]


async def test_run_streams_progress_marks_done(client, session, marks_llm):
    paper, _ = await paper_with_text(session)

    events = parse_sse((await run(client, paper.id)).text)

    names = [name for name, _ in events]
    assert names[-1] == "done" and names.count("progress") == 4
    assert [data["done"] for name, data in events if name == "progress"] == [1, 2, 3, 4]
    assert names.count("mark") == 8
    assert events[-1][1] == {"kept": 8, "dropped": 4}
    mark_events = [data for name, data in events if name == "mark"]
    assert set(mark_events[0]) == MARK_KEYS


async def test_run_refuses_paper_without_pdf_before_streaming(client, session, marks_llm):
    paper, _ = await paper_with_headings(session, HEADINGS, has_pdf=False)

    response = await run(client, paper.id)

    assert response.status_code == 409
    assert response.json()["detail"] == "needs_full_text"
    assert "text/event-stream" not in response.headers["content-type"]


async def test_run_already_running_409(client, session, marks_llm):
    paper, _ = await paper_with_text(session)
    marks_api._running[paper.id] = time.monotonic()

    response = await run(client, paper.id)

    assert (response.status_code, response.json()["detail"]) == (409, "already_running")


async def test_stale_lock_frees_itself(client, session, marks_llm):
    paper, _ = await paper_with_text(session)
    marks_api._running[paper.id] = time.monotonic() - marks_api.RUN_STALE_SECONDS - 1  # a stream that never began

    assert (await run(client, paper.id)).status_code == 200


async def test_lock_released_after_client_disconnect(client, session, marks_llm):
    paper, _ = await paper_with_text(session)
    jobs = await marks.prepare_run(session, paper.id)
    marks_api._running[paper.id] = time.monotonic()

    events = marks_api.run_events(paper.id, jobs, marks_llm)
    await events.__anext__()  # the client read one event, then went away
    await events.aclose()

    assert paper.id not in marks_api._running
    assert (await run(client, paper.id)).status_code == 200


class FailsOnSecondSection:
    """The fake model, except the second call fails mid-answer."""

    model, connection_name, host = "fake", "Fake", "fake"

    def __init__(self):
        self.inner, self.calls = FakeLLM(), 0

    async def stream(self, system, prompt):
        self.calls += 1
        if self.calls == 2:
            raise LLMError("the model stopped")
        async for token in self.inner.stream(system, prompt):
            yield token


async def test_model_error_keeps_done_sections(client, session, app, marks_llm):
    paper, chunks = await paper_with_text(session)
    app.dependency_overrides[resolve_check_llm] = lambda: FailsOnSecondSection()

    events = parse_sse((await run(client, paper.id)).text)

    assert events[-1] == ("error", {"message": "the model stopped", "retryable": True})
    listed = await all_marks(client, paper.id)
    assert {m["section_chunk_id"] for m in listed} == {str(chunks[0].id)}  # the first section only
    assert len(listed) == 2


async def test_rerun_replaces_only_suggested(client, session, marks_llm):
    paper, _ = await paper_with_text(session)
    await run(client, paper.id)
    first = await all_marks(client, paper.id)
    keep = first[0]
    await client.patch(f"/api/marks/{keep['id']}", json={"state": "kept"})

    events = parse_sse((await run(client, paper.id)).text)

    listed = await all_marks(client, paper.id)
    assert events[-1][1] == {"kept": 7, "dropped": 5}
    assert keep["id"] in {m["id"] for m in listed}
    assert [m["state"] for m in listed].count("suggested") == 7


async def test_patch_keep_drop_recolour(client, session, marks_llm):
    paper, _ = await paper_with_text(session)
    await run(client, paper.id)
    mark_id = (await all_marks(client, paper.id))[0]["id"]

    kept = await client.patch(f"/api/marks/{mark_id}", json={"state": "kept"})
    recoloured = await client.patch(f"/api/marks/{mark_id}", json={"category": "assumption"})
    dropped = await client.patch(f"/api/marks/{mark_id}", json={"state": "dropped"})

    assert kept.json()["state"] == "kept"
    assert (recoloured.json()["category"], recoloured.json()["recoloured"]) == ("assumption", True)
    assert dropped.json()["state"] == "dropped"
    assert mark_id not in {m["id"] for m in await all_marks(client, paper.id)}


async def test_patch_unknown_mark_404(client, session, marks_llm):
    response = await client.patch(f"/api/marks/{uuid.uuid4()}", json={"state": "kept"})

    assert response.status_code == 404


async def test_patch_bad_category_422(client, session, marks_llm):
    paper, _ = await paper_with_text(session)
    await run(client, paper.id)
    mark_id = (await all_marks(client, paper.id))[0]["id"]

    response = await client.patch(f"/api/marks/{mark_id}", json={"category": "violet"})

    assert response.status_code == 422


async def test_get_shape(client, session, marks_llm):
    paper, chunks = await paper_with_text(session)
    await run(client, paper.id)

    body = (await client.get(f"/api/papers/{paper.id}/marks")).json()

    assert set(body) == {"marks", "sections"}
    assert set(body["marks"][0]) == MARK_KEYS
    assert {s["cut"] for s in body["sections"]} == {False}
    assert len(body["sections"]) == 4


async def test_no_bulk_route(client, session, marks_llm):
    paper, _ = await paper_with_text(session)

    response = await client.patch(f"/api/papers/{paper.id}/marks", json={"state": "kept"})

    assert response.status_code in (404, 405)
