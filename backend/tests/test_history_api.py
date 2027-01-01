"""The history routes (M42.1 Task 8): a paper's and a search result's history, as JSON, with no key or ID in it."""

import json
import uuid

import pytest
from test_chart_notes import make_paper

from app.core.history import people
from app.core.history.record import Change, record
from app.core.search import search_hits
from app.schemas.workspace_search import HitReviewUpdate
from tests.screening_pool import make_pool

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

ITEM_FIELDS = {
    "id", "at", "who", "is_me", "made_by", "accepted_ai", "kind", "workspace", "status", "reason", "note", "text",
    "source", "before_history",
}  # fmt: skip


async def test_the_paper_route_returns_items_with_exactly_the_documented_fields(session, client):
    workspace, [hit] = await make_pool(session, [("a", "relevant")])
    paper = await make_paper(session)
    hit.paper_id = paper.id
    await search_hits.review_hit(
        session,
        hit.id,
        workspace.id,
        HitReviewUpdate(stage1_status="not_relevant", stage1_exclude_reason="wrong_topic"),
    )
    response = await client.get(f"/api/papers/{paper.id}/history")
    assert response.status_code == 200
    item, earlier = response.json()  # the new decision, and the one from before history was kept
    assert set(item) == set(earlier) == ITEM_FIELDS
    assert (earlier["status"], earlier["before_history"], earlier["at"]) == ("relevant", True, None)
    assert item["workspace"] == workspace.name and item["status"] == "not_relevant"


async def test_the_hit_route_returns_the_hits_history(session, client):
    workspace, [hit] = await make_pool(session, [("a", None)])
    await search_hits.review_hit(session, hit.id, workspace.id, HitReviewUpdate(stage1_status="relevant"))
    response = await client.get(f"/api/workspaces/{workspace.id}/search/hits/{hit.id}/history")
    assert response.status_code == 200
    assert [i["kind"] for i in response.json()] == ["decision.first"]


async def test_an_unknown_paper_is_404(session, client):
    assert (await client.get(f"/api/papers/{uuid.uuid4()}/history")).status_code == 404


async def test_another_workspaces_result_is_404(session, client):
    workspace, [hit] = await make_pool(session, [("a", "relevant")])
    other, _ = await make_pool(session, [])
    response = await client.get(f"/api/workspaces/{other.id}/search/hits/{hit.id}/history")
    assert response.status_code == 404


async def test_no_history_answer_contains_a_key(session, client):
    workspace, [hit] = await make_pool(session, [("a", "relevant")])
    paper = await make_paper(session)
    hit.paper_id = paper.id
    await record(session, [Change("paper.added", {}, workspace_id=workspace.id, paper_id=paper.id)])
    mine = await people.my_keys(session)
    person_id = (await people.me(session)).person_id
    answers = [
        (await client.get(f"/api/papers/{paper.id}/history")).content,
        (await client.get(f"/api/workspaces/{workspace.id}/search/hits/{hit.id}/history")).content,
    ]
    for answer in answers:
        text = answer.decode()
        assert json.loads(text) is not None
        for secret in (mine.signing.hex(), mine.receiving, person_id):
            assert secret not in text
