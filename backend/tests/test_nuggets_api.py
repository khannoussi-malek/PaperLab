"""The nuggets draft's routes (M83 §1): the run's stream, the newest draft, keeping and dropping a line."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import uuid

import pytest
from conftest import parse_sse
from test_briefs_api import fake_stack  # noqa: F401
from test_five_cs_draft import HEADINGS, TEXTS, three_kept
from test_sections import paper_with_headings

pytestmark = pytest.mark.anyio


def draft_url(paper_id):
    return f"/api/papers/{paper_id}/nuggets/draft"


def line_url(paper_id, output_id, index, action):
    return f"{draft_url(paper_id)}/{output_id}/lines/{index}/{action}"


async def run_draft(client, paper_id) -> uuid.UUID:
    events = parse_sse((await client.post(draft_url(paper_id), json={})).text)
    return uuid.UUID(events[-1][1]["output_id"])


async def test_run_streams_only_kept_lines_and_get_shows_them(client, session, fake_llm):
    paper, _, _ = await three_kept(session)
    assert (await client.get(draft_url(paper.id))).json() is None

    events = parse_sse((await client.post(draft_url(paper.id), json={})).text)

    tokens = "".join(data["text"] for name, data in events if name == "token")
    assert tokens.startswith("Claim:") and "no citation" not in tokens
    body = (await client.get(draft_url(paper.id))).json()
    assert body["n_marks"] == 3 and body["stale"] is False
    assert [(line["index"], line["type"], line["state"], line["note_id"]) for line in body["lines"]] == [
        (0, "claim", "offered", None),
        (1, "method", "offered", None),
    ]
    assert [mark["k"] for mark in body["lines"][1]["marks"]] == [2, 3]
    assert set(body["lines"][0]["marks"][0]) == {"id", "k", "quote", "page", "kept"}
    assert body["lines"][0]["marks"][0]["kept"] is True


async def test_run_refuses_with_fewer_than_three_kept_marks(client, session, fake_llm):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    response = await client.post(draft_url(paper.id), json={})
    assert (response.status_code, response.json()["detail"]) == (409, "no_kept_marks")
    assert (await client.post(draft_url(uuid.uuid4()), json={})).status_code == 404


async def test_keep_then_get_shows_kept_with_its_note(client, session, fake_llm):
    paper, _, _ = await three_kept(session)
    output_id = await run_draft(client, paper.id)

    response = await client.post(line_url(paper.id, output_id, 0, "keep"))

    assert response.status_code == 201
    note = response.json()
    assert (note["kind"], note["provenance"]) == ("nugget", "llm") and note["body"].startswith("Claim:")
    line = (await client.get(draft_url(paper.id))).json()["lines"][0]
    assert (line["state"], line["note_id"]) == ("kept", note["id"])


async def test_keep_unknown_line_is_404(client, session, fake_llm):
    paper, _, _ = await three_kept(session)
    output_id = await run_draft(client, paper.id)
    response = await client.post(line_url(paper.id, output_id, 7, "keep"))
    assert (response.status_code, response.json()["detail"]) == (404, "line_not_found")
    response = await client.post(line_url(paper.id, uuid.uuid4(), 0, "keep"))
    assert (response.status_code, response.json()["detail"]) == (404, "draft_not_found")


async def test_drop_then_get_shows_dropped(client, session, fake_llm):
    paper, _, _ = await three_kept(session)
    output_id = await run_draft(client, paper.id)

    assert (await client.post(line_url(paper.id, output_id, 1, "drop"))).status_code == 204

    states = [line["state"] for line in (await client.get(draft_url(paper.id))).json()["lines"]]
    assert states == ["offered", "dropped"]
    await client.post(line_url(paper.id, output_id, 0, "keep"))
    response = await client.post(line_url(paper.id, output_id, 0, "drop"))
    assert (response.status_code, response.json()["detail"]) == (409, "line_kept")
