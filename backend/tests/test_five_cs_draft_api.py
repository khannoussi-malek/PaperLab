"""The five Cs draft's routes (M81 §6): the run's stream, the newest draft, and saving kept lines as a note."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import uuid

import pytest
from conftest import parse_sse
from sqlalchemy import update
from test_briefs_api import fake_stack  # noqa: F401
from test_five_cs_draft import HEADINGS, TEXTS, three_kept
from test_sections import paper_with_headings

from app.core.papers import marks
from app.models import LLMModel, LLMOutput

pytestmark = pytest.mark.anyio


def draft_url(paper_id):
    return f"/api/papers/{paper_id}/five-cs/draft"


def note_url(paper_id, output_id):
    return f"{draft_url(paper_id)}/{output_id}/note"


async def run_draft(client, paper_id) -> uuid.UUID:
    """Streams a draft and returns its output id from the done event."""
    events = parse_sse((await client.post(draft_url(paper_id), json={})).text)
    return uuid.UUID(events[-1][1]["output_id"])


async def test_draft_streams_kept_lines_and_get_shows_it(client, session, fake_llm):
    paper, _, _ = await three_kept(session)

    response = await client.post(draft_url(paper.id), json={})

    events = parse_sse(response.text)
    names = [name for name, _ in events]
    assert names[0] == "sources" and names[-1] == "done"
    tokens = "".join(data["text"] for name, data in events if name == "token")
    assert "Clarity" not in tokens and "Category:" in tokens
    body = (await client.get(draft_url(paper.id))).json()
    assert body["n_marks"] == 3 and body["stale"] is False
    assert [line["c"] for line in body["lines"]] == ["category", "context", "correctness", "contributions"]
    contributions = body["lines"][3]
    assert [mark["k"] for mark in contributions["marks"]] == [1, 3]
    assert set(body["lines"][0]) == {"c", "text", "marks"}


async def test_draft_refusals(client, session, fake_llm):
    missing = await client.post(draft_url(uuid.uuid4()), json={})
    not_ready, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS, status="embedding")
    no_marks, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS)

    not_ready_response = await client.post(draft_url(not_ready.id), json={})
    no_marks_response = await client.post(draft_url(no_marks.id), json={})

    assert missing.status_code == 404
    assert (not_ready_response.status_code, not_ready_response.json()["detail"]) == (409, "paper_not_ready")
    assert (no_marks_response.status_code, no_marks_response.json()["detail"]) == (409, "no_kept_marks")
    assert "text/event-stream" not in no_marks_response.headers["content-type"]


async def test_draft_without_a_model_is_a_conflict(client, session, fake_stack):
    paper, _, _ = await three_kept(session)
    await session.execute(update(LLMModel).values(is_default=False))

    response = await client.post(draft_url(paper.id), json={})

    assert (response.status_code, response.json()["detail"]) == (409, "no_model")


async def test_get_without_draft_is_null(client, session):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS)

    assert (await client.get(draft_url(paper.id))).json() is None
    assert (await client.get(draft_url(uuid.uuid4()))).status_code == 404


async def test_save_note_keep_rules(client, session, fake_llm):
    paper, _, _ = await three_kept(session)
    output_id = await run_draft(client, paper.id)
    url = note_url(paper.id, output_id)

    empty = await client.post(url, json={"keep": []})
    clarity = await client.post(url, json={"keep": ["clarity"]})
    stored = await session.get(LLMOutput, output_id)
    lines = [line for line in stored.check_result["lines"] if line["c"] != "context"]
    await session.execute(
        update(LLMOutput).where(LLMOutput.id == output_id).values(check_result={**stored.check_result, "lines": lines})
    )
    await session.commit()
    missing_c = await client.post(url, json={"keep": ["context"]})

    assert (empty.status_code, empty.json()["detail"]) == (422, "nothing_kept")
    assert clarity.status_code == 422
    assert (missing_c.status_code, missing_c.json()["detail"]) == (422, "bad_keep")

    first = await client.post(url, json={"keep": ["category", "contributions"]})
    second = await client.post(url, json={"keep": ["category", "contributions"]})

    assert first.status_code == 201
    note = first.json()
    assert (note["kind"], note["provenance"], note["paper_ids"]) == ("five_cs", "llm", [str(paper.id)])
    assert note["body"].split("\n")[-1] == "Clarity:"
    assert second.status_code == 201 and second.json()["id"] != note["id"]


async def test_save_note_stale_and_unknown(client, session, fake_llm):
    paper, _, kept = await three_kept(session)
    other, _, _ = await three_kept(session)
    output_id = await run_draft(client, paper.id)
    await marks.decide(session, kept[2].id, "dropped", None)

    stale = await client.post(note_url(paper.id, output_id), json={"keep": ["contributions"]})
    wrong_paper = await client.post(note_url(other.id, output_id), json={"keep": ["category"]})

    assert (stale.status_code, stale.json()["detail"]) == (409, "draft_stale")
    assert (await client.get(draft_url(paper.id))).json()["stale"] is True
    assert wrong_paper.status_code == 404


async def test_a_mark_cited_only_by_an_unkept_line_does_not_block_the_save(client, session, fake_llm):
    paper, _, kept = await three_kept(session)
    output_id = await run_draft(client, paper.id)
    await marks.decide(session, kept[1].id, "dropped", None)  # [M2]: cited by Context only

    saved = await client.post(note_url(paper.id, output_id), json={"keep": ["category"]})

    assert saved.status_code == 201
