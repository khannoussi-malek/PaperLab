"""The open-problems draft's routes (M83 §3): the run's stream, the newest draft, keeping and dropping a line."""

import uuid

import pytest
from conftest import parse_sse
from test_five_cs_draft import three_kept
from test_open_problems import with_nugget_and_assumption

pytestmark = pytest.mark.anyio


def draft_url(paper_id):
    return f"/api/papers/{paper_id}/open-problems/draft"


async def run_draft(client, paper_id) -> uuid.UUID:
    events = parse_sse((await client.post(draft_url(paper_id), json={})).text)
    return uuid.UUID(events[-1][1]["output_id"])


async def test_run_streams_only_kept_lines_and_get_shows_them_with_their_inputs(client, session, fake_llm):
    paper, _, _ = await with_nugget_and_assumption(session)
    assert (await client.get(draft_url(paper.id))).json() is None

    events = parse_sse((await client.post(draft_url(paper.id), json={})).text)

    tokens = "".join(data["text"] for name, data in events if name == "token")
    assert tokens.startswith("Open problem:") and "no citation" not in tokens
    body = (await client.get(draft_url(paper.id))).json()
    assert [(line["state"], [c["tag"] for c in line["cites"]]) for line in body["lines"]] == [("offered", ["N1", "M1"])]


async def test_run_refuses_with_nothing_to_draft(client, session, fake_llm):
    paper, _, _ = await three_kept(session)
    refused = await client.post(draft_url(paper.id), json={})
    assert (refused.status_code, refused.json()["detail"]) == (409, "nothing_to_draft")


async def test_keep_then_drop_and_unknown_line(client, session, fake_llm):
    paper, _, _ = await with_nugget_and_assumption(session)
    output_id = await run_draft(client, paper.id)

    kept = await client.post(f"{draft_url(paper.id)}/{output_id}/lines/0/keep")

    assert kept.status_code == 201 and kept.json()["kind"] == "future_work"
    assert (await client.get(draft_url(paper.id))).json()["lines"][0]["note_id"] == kept.json()["id"]
    refused = await client.post(f"{draft_url(paper.id)}/{output_id}/lines/0/drop")
    assert (refused.status_code, refused.json()["detail"]) == (409, "line_kept")
    assert (await client.post(f"{draft_url(paper.id)}/{output_id}/lines/3/keep")).status_code == 404
