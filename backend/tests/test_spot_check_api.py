import uuid
from datetime import datetime, timedelta, timezone

import pytest

from tests.screening_pool import BASE, make_pool

pytestmark = pytest.mark.anyio

AFTER_EVERYTHING = (BASE + timedelta(days=1)).isoformat()


async def _check(client, workspace, since=None):
    response = await client.get(
        f"/api/workspaces/{workspace.id}/search/hits/spot-check", params={"since": since} if since else {})
    assert response.status_code == 200, response.text
    return response.json()


def _ids(body):
    return [item["id"] for item in body["items"]]


async def _decide(session, hits, hit_id, status):
    hit = next(h for h in hits if str(h.id) == hit_id)
    hit.stage1_status, hit.stage1_decided_at = status, datetime.now(timezone.utc)
    await session.flush()


async def test_the_same_five_stay_picked_while_they_are_decided(client, session):
    workspace, hits = await make_pool(session, [("x", None)] * 40)
    first = await _check(client, workspace)
    assert (len(first["items"]), first["size"], first["checked"], first["relevant"]) == (5, 5, 0, 0)
    for picked, status in zip(_ids(first), ["not_relevant", "maybe", "relevant"], strict=False):
        await _decide(session, hits, picked, status)
    again = await _check(client, workspace, first["as_of"])  # sent back exactly as it came
    assert _ids(again) == _ids(first)[3:]
    assert (again["size"], again["checked"], again["relevant"]) == (5, 3, 2)  # maybe counts, as in the ranking
    assert again["as_of"] == first["as_of"]


async def test_papers_found_later_or_decided_before_never_join(client, session):
    workspace, hits = await make_pool(
        session, [("old", "not_relevant")] * 3 + [("left", None)] * 2 + [("late", None)] * 3)
    for hit in hits[5:]:
        hit.first_seen_at = BASE + timedelta(days=2)
    await session.flush()
    body = await _check(client, workspace, AFTER_EVERYTHING)
    assert set(_ids(body)) == {str(hits[3].id), str(hits[4].id)}
    assert (body["size"], body["checked"]) == (2, 0)


async def test_another_start_picks_other_papers(client, session):
    workspace, _ = await make_pool(session, [("x", None)] * 40)
    samples = {
        tuple(_ids(await _check(client, workspace, (BASE + timedelta(days=day)).isoformat()))) for day in range(1, 5)
    }
    assert len(samples) == 4


async def test_it_only_picks_papers_the_ranking_still_lists(client, session):
    workspace, _ = await make_pool(session, [("a", "relevant"), ("b", "not_relevant")] + [("x", None)] * 8)
    await make_pool(session, [("theirs", None)] * 8)
    ranked = (await client.get(f"/api/workspaces/{workspace.id}/search/hits/ranked")).json()
    picked = _ids(await _check(client, workspace))
    assert len(picked) == 5 and set(picked) <= set(_ids(ranked))


async def test_nothing_left_is_an_empty_sample(client, session):
    workspace, _ = await make_pool(session, [("a", "relevant")])
    body = await _check(client, workspace)
    assert (body["items"], body["size"], body["checked"], body["relevant"]) == ([], 0, 0, 0)


async def test_bad_requests(client, session):
    assert (await client.get(f"/api/workspaces/{uuid.uuid4()}/search/hits/spot-check")).status_code == 404
    workspace, _ = await make_pool(session, [])
    url = f"/api/workspaces/{workspace.id}/search/hits/spot-check"
    assert (await client.get(url, params={"since": "2026-09-01T00:00:00"})).status_code == 422  # no timezone
