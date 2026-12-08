"""The typed-links draft's routes (M83 §2): candidates, the run's stream, the newest draft, keep and drop, the typed
links list, and editing a link's kind."""

import uuid

import pytest
from conftest import parse_sse
from test_links_draft import add_paper, two_papers

pytestmark = pytest.mark.anyio


def base(paper_id):
    return f"/api/papers/{paper_id}/links"


async def run_draft(client, paper_id, other_id) -> uuid.UUID:
    events = parse_sse((await client.post(f"{base(paper_id)}/draft/{other_id}", json={})).text)
    return uuid.UUID(events[-1][1]["output_id"])


async def test_run_streams_only_kept_lines_and_get_shows_them(client, session, fake_llm):
    a, b, _, _ = await two_papers(session)
    assert [c["title"] for c in (await client.get(f"{base(a.id)}/candidates")).json()] == ["Reader paper"]
    assert (await client.get(f"{base(a.id)}/draft")).json() is None

    events = parse_sse((await client.post(f"{base(a.id)}/draft/{b.id}", json={})).text)

    tokens = "".join(data["text"] for name, data in events if name == "token")
    assert tokens.startswith("Agrees:") and "no quotes" not in tokens
    body = (await client.get(f"{base(a.id)}/draft")).json()
    assert (body["other_id"], body["other_title"]) == (str(b.id), "Reader paper")
    assert [(line["kind"], line["state"], line["link_id"]) for line in body["lines"]] == [("agrees", "offered", None)]


async def test_run_refuses_the_same_paper_and_a_paper_not_ready(client, session, fake_llm):
    a, _, _, _ = await two_papers(session)
    busy, _ = await add_paper(session, "Busy paper", ["x"], status="embedding")
    assert (await client.post(f"{base(a.id)}/draft/{a.id}", json={})).status_code == 422
    refused = await client.post(f"{base(a.id)}/draft/{busy.id}", json={})
    assert (refused.status_code, refused.json()["detail"]) == (409, "paper_not_ready")


async def test_keep_makes_a_typed_link_listed_from_both_sides_and_a_second_is_link_exists(client, session, fake_llm):
    a, b, _, _ = await two_papers(session)
    first, second = await run_draft(client, a.id, b.id), await run_draft(client, a.id, b.id)

    kept = await client.post(f"{base(a.id)}/draft/{first}/lines/0/keep")

    assert kept.status_code == 201
    link = kept.json()
    assert (link["kind"], link["provenance"], link["from_paper"]) == ("agrees", "llm", str(a.id))
    typed = (await client.get(f"{base(b.id)}/typed")).json()
    assert [(t["kind"], t["other_title"], t["provenance"]) for t in typed] == [("agrees", "Memory paper", "llm")]
    refused = await client.post(f"{base(a.id)}/draft/{second}/lines/0/keep")
    assert (refused.status_code, refused.json()["detail"]) == (409, "link_exists")


async def test_drop_then_get_shows_dropped_and_an_unknown_line_is_404(client, session, fake_llm):
    a, b, _, _ = await two_papers(session)
    output_id = await run_draft(client, a.id, b.id)
    assert (await client.post(f"{base(a.id)}/draft/{output_id}/lines/0/drop")).status_code == 204
    assert (await client.get(f"{base(a.id)}/draft")).json()["lines"][0]["state"] == "dropped"
    assert (await client.post(f"{base(a.id)}/draft/{output_id}/lines/5/keep")).status_code == 404


async def test_patch_sets_the_kind_and_marks_an_llm_link_edited(client, session, fake_llm):
    a, b, _, _ = await two_papers(session)
    output_id = await run_draft(client, a.id, b.id)
    link_id = (await client.post(f"{base(a.id)}/draft/{output_id}/lines/0/keep")).json()["id"]

    edited = (await client.patch(f"/api/links/{link_id}", json={"kind": "contradicts"})).json()
    assert (edited["kind"], edited["provenance"], edited["label"]) == (
        "contradicts", "llm_edited", "both papers stand on the same ground",
    )  # fmt: skip
    renamed = (await client.patch(f"/api/links/{link_id}", json={"label": "disagrees on recall"})).json()
    assert (renamed["kind"], renamed["label"]) == ("contradicts", "disagrees on recall")
    assert (await client.patch(f"/api/links/{link_id}", json={"kind": "refutes"})).status_code == 422
    assert (await client.patch(f"/api/links/{link_id}", json={})).status_code == 422
    assert (await client.patch(f"/api/links/{link_id}", json={"label": None})).status_code == 422


async def test_keep_is_404_when_the_other_paper_was_deleted(client, session, fake_llm):
    a, b, _, _ = await two_papers(session)
    output_id = await run_draft(client, a.id, b.id)
    assert (await client.delete(f"/api/papers/{b.id}")).status_code in (200, 204)
    assert (await client.post(f"{base(a.id)}/draft/{output_id}/lines/0/keep")).status_code == 404
