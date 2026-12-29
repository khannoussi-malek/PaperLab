"""Hits scored by how much they read like the workspace's trusted papers, and the default order that leads with it."""

import pytest
from sqlalchemy import select

from app.core.search import search_hits, similarity
from app.models import Paper, workspace_papers
from app.models.references import ExternalRef
from app.models.workspace_search import WorkspaceSearchHit
from tests.screening_pool import make_pool

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

TOPIC = "creativity of software developers during requirements workshops"
OTHER = "protein folding in yeast cells under heat stress"
MIXED = "software for measuring protein folding"


async def _pool(session, *texts, trusted=(TOPIC, "creative requirements engineering workshops with developers")):
    workspace, hits = await make_pool(session, [(text, None) for text in texts])
    for number, text in enumerate(trusted):
        paper = Paper(title=f"Trusted {number}", abstract=text)
        session.add(paper)
        await session.flush()
        await session.execute(workspace_papers.insert().values(workspace_id=workspace.id, paper_id=paper.id))
    return workspace, hits


async def _scores(session, hits):
    for hit in hits:
        await session.refresh(hit)
    return [hit.similarity for hit in hits]


async def test_hits_like_the_trusted_papers_score_higher_and_lead_the_default_order(session):
    workspace, hits = await _pool(session, OTHER, MIXED, TOPIC)
    assert await similarity.score(session, workspace.id) == 3
    other, mixed, topic = await _scores(session, hits)
    assert topic == similarity.SCALE and topic > mixed > other
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert [i["id"] for i in items] == [hits[2].id, hits[1].id, hits[0].id]


async def test_a_bare_one_word_title_does_not_beat_a_real_abstract_on_the_topic(session):
    workspace, (word, abstract) = await _pool(
        session, "", "how software teams use creativity techniques to find requirements", trusted=("creativity", TOPIC)
    )
    ref = await session.get(ExternalRef, word.external_ref_id)
    ref.title = "Creativity"
    await session.flush()
    await similarity.score(session, workspace.id)
    scores = await _scores(session, [word, abstract])
    assert scores[0] < scores[1]


async def test_scores_are_the_same_read_in_small_chunks(session, monkeypatch):
    workspace, hits = await _pool(session, OTHER, MIXED, TOPIC, "", TOPIC + " " + OTHER)
    await similarity.score(session, workspace.id)
    whole = await _scores(session, hits)
    monkeypatch.setattr(similarity, "CHUNK", 2)
    workspace.similarity_basis = None
    await session.flush()
    assert await similarity.score(session, workspace.id) == 0  # nothing changed
    assert await _scores(session, hits) == whole and whole[3] < whole[2]


async def test_nothing_is_recomputed_until_the_hits_or_the_trusted_papers_change(session, monkeypatch):
    workspace, hits = await _pool(session, OTHER, TOPIC)
    await similarity.score(session, workspace.id)
    reads = []
    real = similarity._hits
    monkeypatch.setattr(similarity, "_hits", lambda *args: reads.append(1) or real(*args))
    assert await similarity.score(session, workspace.id) == 0 and reads == []
    before = await _scores(session, hits)
    hits[0].stage1_status = "relevant"  # the owner trusts the yeast paper after all
    await session.flush()
    assert await similarity.score(session, workspace.id) > 0 and len(reads) == 2
    assert (await _scores(session, hits))[0] > before[0]


async def test_too_few_trusted_papers_score_nothing(session):
    workspace, hits = await _pool(session, OTHER, TOPIC, trusted=(TOPIC,))
    assert await similarity.score(session, workspace.id) == 0
    assert await _scores(session, hits) == [None, None]


async def test_scores_go_when_the_trusted_papers_do(session):
    workspace, hits = await _pool(session, OTHER, TOPIC)
    await similarity.score(session, workspace.id)
    await session.execute(workspace_papers.delete().where(workspace_papers.c.workspace_id == workspace.id))
    assert await similarity.score(session, workspace.id) == 2
    assert await _scores(session, hits) == [None, None]


async def test_a_hit_imported_into_the_library_counts_once(session):
    workspace, hits = await _pool(session, TOPIC, OTHER)
    paper_id = await session.scalar(
        select(workspace_papers.c.paper_id).where(workspace_papers.c.workspace_id == workspace.id).limit(1)
    )
    hits[0].stage1_status, hits[0].paper_id = "relevant", paper_id
    await session.flush()
    assert len(await similarity._trusted(session, workspace.id)) == 2


async def test_an_imported_read_only_workspace_gets_its_order_too(session):
    workspace, _ = await _pool(session, TOPIC)
    workspace.read_only = True
    await session.flush()
    assert workspace.id in await similarity.workspaces_with_hits(session)


async def test_a_failure_is_logged_and_never_raised(session, monkeypatch, caplog):
    workspace, _ = await _pool(session, TOPIC)

    async def broken(*_args):
        raise RuntimeError("boom")

    monkeypatch.setattr(similarity, "score", broken)
    assert await similarity.score_quietly(session, workspace.id) == 0
    assert "not updated" in caplog.text


async def test_match_venue_and_ai_score_nudge_but_do_not_overrule_similarity(session):
    """Points: similarity, +150 for a match, -30 per venue tier, +100 per AI point."""
    workspace, (like, unlike_top, a, b, c, d) = await make_pool(session, [("x", None)] * 6)
    for hit, score, match, tier, ai in (
        (like, 900, False, 5, None), (unlike_top, 100, True, 1, None),  # 750 against 220
        (a, 500, True, 5, None), (b, 500, True, 1, None), (c, 500, False, 1, None), (d, 450, True, 1, 3),
    ):  # fmt: skip
        hit.similarity, hit.query_match, hit.suggestion_relevance = score, match, ai
        (await session.get(ExternalRef, hit.external_ref_id)).venue_tier = tier
    await session.flush()
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert [i["id"] for i in items] == [h.id for h in (d, like, b, a, c, unlike_top)]


async def test_a_link_adds_to_similarity_and_does_not_overrule_it(session):
    workspace, (alike, linked, alike_and_linked) = await make_pool(session, [("x", None)] * 3)
    alike.similarity, linked.graph_rank = 900, 300
    alike_and_linked.similarity, alike_and_linked.graph_rank = 700, 300
    await session.flush()
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert [i["id"] for i in items] == [alike_and_linked.id, alike.id, linked.id]


async def test_the_default_order_pages_over_every_combination_of_missing_values(session):
    workspace, hits = await make_pool(session, [("x", None)] * 24)
    for i, hit in enumerate(hits):
        hit.similarity = (None, 0, 40, 40)[i % 4]
        hit.graph_links, hit.graph_rank = ((None, None), (2, None), (2, 150))[i % 3]
        hit.query_match = (None, True, False)[i % 3]
        hit.suggestion_relevance = (None, 4)[i % 2]
        (await session.get(ExternalRef, hit.external_ref_id)).venue_tier = (None, 1, 5)[i % 3]
    await session.flush()
    full = [i["id"] for i in (await search_hits.list_hits(session, workspace.id, limit=100, sort="best"))[0]]
    paged, after = [], None
    while True:
        page, after = await search_hits.list_hits(session, workspace.id, limit=5, after=after, sort="best")
        paged += [i["id"] for i in page]
        if after is None:
            break
    assert paged == full and len(set(full)) == len(hits) == await session.scalar(
        select(similarity.func.count(WorkspaceSearchHit.id)).where(WorkspaceSearchHit.workspace_id == workspace.id)
    )
