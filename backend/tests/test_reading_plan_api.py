"""The pass-2 reading plan API (M81 §5): the background run route, the plan's list, questions, edits and deletes."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import uuid

import pytest
from conftest import parse_sse
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession
from test_background import add_ref, paper_with_refs
from test_briefs_api import HEADINGS, fake_stack  # noqa: F401
from test_sections import paper_with_headings

from app.models import ExternalRef, LLMModel, ReadingPlanItem

pytestmark = pytest.mark.anyio
CONCEPT = "prior work on this topic"


def run(client, paper_id):
    return client.post(f"/api/papers/{paper_id}/background/run", json={})


async def plan(client, paper_id):
    return (await client.get(f"/api/papers/{paper_id}/plan")).json()


def item(paper, kind, text, **fields):
    fields.setdefault("provenance", "llm")
    fields.setdefault("state", "kept")
    return ReadingPlanItem(paper_id=paper.id, kind=kind, text=text, **fields)


async def add_items(session: AsyncSession, *items):
    session.add_all(items)
    await session.commit()
    return items


async def test_background_run_streams_kept_lines_and_saves(client, session, fake_llm):
    paper, _ = await paper_with_refs(session, "Prior ref one", "Prior ref two", "Prior ref three")

    events = parse_sse((await run(client, paper.id)).text)

    names = [name for name, _ in events]
    assert names[0] == "sources" and names[-1] == "done"
    tokens = "".join(data["text"] for name, data in events if name == "token")
    assert "[R99]" not in tokens and CONCEPT in tokens
    assert events[-1][1]["output_id"]
    body = await plan(client, paper.id)
    kinds = [i["kind"] for i in body["items"]]
    assert kinds == ["background", "background", "question"]
    # the reply's own order: each row of one save gets its own timestamp
    assert [i["text"] for i in body["items"][:2]] == [CONCEPT, "basic probability"]
    assert body["has_references"] is True


async def test_background_run_refusals(client, session, fake_llm):
    no_pdf, _ = await paper_with_headings(session, HEADINGS, has_pdf=False)
    embedding, _ = await paper_with_headings(session, HEADINGS, status="embedding")

    missing = await run(client, uuid.uuid4())
    without_pdf = await run(client, no_pdf.id)
    not_ready = await run(client, embedding.id)

    assert (missing.status_code, without_pdf.status_code, not_ready.status_code) == (404, 409, 409)
    assert (without_pdf.json()["detail"], not_ready.json()["detail"]) == ("needs_full_text", "paper_not_ready")
    assert "text/event-stream" not in without_pdf.headers["content-type"]


async def test_background_run_without_a_model_is_a_conflict(client, session, fake_stack):
    paper, _ = await paper_with_headings(session, HEADINGS)
    await session.execute(update(LLMModel).values(is_default=False))

    response = await run(client, paper.id)

    assert (response.status_code, response.json()["detail"]) == (409, "no_model")


async def test_add_question_rules(client, session):
    paper, _ = await paper_with_headings(session, HEADINGS)

    blank = await client.post(f"/api/papers/{paper.id}/plan/questions", json={"text": "   "})
    long = await client.post(f"/api/papers/{paper.id}/plan/questions", json={"text": "a" * 300 + "?"})
    no_mark = await client.post(f"/api/papers/{paper.id}/plan/questions", json={"text": "Does recall hold"})
    good = await client.post(
        f"/api/papers/{paper.id}/plan/questions", json={"text": "  Does recall hold across documents?  "}
    )

    assert [r.status_code for r in (blank, long, no_mark)] == [422, 422, 422]
    assert [r.json()["detail"] for r in (blank, long, no_mark)] == [
        "empty_question", "question_too_long", "not_a_question",
    ]  # fmt: skip
    assert good.status_code == 201
    assert (good.json()["kind"], good.json()["provenance"], good.json()["state"]) == ("question", "human", "kept")
    assert good.json()["text"] == "Does recall hold across documents?"


async def test_patch_rules(client, session):
    paper, _ = await paper_with_headings(session, HEADINGS)
    background, suggested, human = await add_items(
        session,
        item(paper, "background", CONCEPT),
        item(paper, "question", "Why does recall hold?", state="suggested"),
        item(paper, "question", "Is it stable?", provenance="human"),
    )

    async def patch(target, **body):
        response = await client.patch(f"/api/plan/{target.id}", json=body)
        return response.status_code, response.json()

    assert await patch(suggested, mark="known") == (422, {"detail": "mark_on_question"})
    assert await patch(suggested) == (422, {"detail": "nothing_to_change"})
    assert (await patch(background, state="kept"))[1]["detail"] == "bad_state"
    kept = await patch(suggested, state="kept")
    assert (kept[0], kept[1]["state"], kept[1]["provenance"]) == (200, "kept", "llm")
    assert await patch(suggested, state="kept") == (422, {"detail": "bad_state"})
    assert (await patch(suggested, text="Why does it hold?"))[1]["provenance"] == "llm_edited"
    assert (await patch(human, text="Is it stable across runs?"))[1]["provenance"] == "human"
    marked = await patch(background, mark="look_up", done=True)
    assert (marked[1]["mark"], marked[1]["done"]) == ("look_up", True)
    assert (await patch(background, done=False))[1]["done"] is False
    assert (await patch(background, text="   "))[1]["detail"] == "empty_text"
    assert (await patch(background, text="x" * 301))[1]["detail"] == "text_too_long"
    assert (await client.patch(f"/api/plan/{uuid.uuid4()}", json={"done": True})).status_code == 404


async def test_delete_item(client, session):
    paper, _ = await paper_with_headings(session, HEADINGS)
    suggested, own, kept, concept = await add_items(
        session,
        item(paper, "question", "Why does recall hold?", state="suggested"),
        item(paper, "question", "Why this dataset?", provenance="human"),
        item(paper, "question", "Why this metric?"),
        item(paper, "background", "layer normalization"),
    )

    first = await client.delete(f"/api/plan/{suggested.id}")
    second = await client.delete(f"/api/plan/{suggested.id}")
    assert (first.status_code, second.status_code) == (204, 404)
    assert (await client.delete(f"/api/plan/{own.id}")).status_code == 204
    # only a suggestion or the reader's own question is removed (spec 5.2): kept AI items and concepts stay
    for refused in (kept, concept):
        response = await client.delete(f"/api/plan/{refused.id}")
        assert (response.status_code, response.json()["detail"]) == (422, "not_removable")


async def test_text_over_the_boundary_cap_is_refused_before_the_rules(client, session):
    paper, _ = await paper_with_headings(session, HEADINGS)
    response = await client.post(f"/api/papers/{paper.id}/plan/questions", json={"text": "why? " * 1000})
    assert response.status_code == 422 and isinstance(response.json()["detail"], list)  # the schema's, not the rule's


async def test_plan_joins_library_copy_and_survives_ref_delete(client, session):
    paper, refs = await paper_with_refs(session, "Prior ref one")
    library, _ = await paper_with_headings(session, HEADINGS)
    refs[0].imported_as = library.id
    [line] = await add_items(session, item(paper, "background", CONCEPT, ref_id=refs[0].id))

    found = (await plan(client, paper.id))["items"][0]
    assert found["ref"] == {
        "id": str(refs[0].id), "title": "Prior ref one", "year": 2001, "first_author": "Ann Lee",
        "library_paper_id": str(library.id),
    }  # fmt: skip

    await session.execute(delete(ExternalRef).where(ExternalRef.id == refs[0].id))
    await session.commit()

    survived = (await plan(client, paper.id))["items"]
    assert [(i["id"], i["ref"]) for i in survived] == [(str(line.id), None)]


async def test_has_references_flag(client, session):
    paper, _ = await paper_with_headings(session, HEADINGS)
    assert (await plan(client, paper.id))["has_references"] is False

    await add_ref(session, paper, "Citing ref", direction="cited_by")
    assert (await plan(client, paper.id))["has_references"] is False

    await add_ref(session, paper, "Cited ref", direction="cites")
    assert (await plan(client, paper.id))["has_references"] is True
    assert (await client.get(f"/api/papers/{uuid.uuid4()}/plan")).status_code == 404
