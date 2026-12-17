"""M91: the ranking lists in the database, tiers on references, the query match on hits, "Best venues first", and the
hourly job that downloads the lists."""

import contextlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs

import httpx
import pytest
from sqlalchemy import func, select

from app.core.search import batch_fetch, search_hits, venue_ranks
from app.domain.candidates import Candidate
from app.domain.errors import InvalidInput
from app.models.references import ExternalRef
from app.models.venue_rank import VenueRank
from app.models.workspace_search import WorkspaceSearchHit, WorkspaceSearchRun
from app.providers import openalex
from app.workers import search_quality as job_module
from tests.screening_pool import make_pool

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

CORE_CSV = (
    "1209,International Conference on Software Engineering,ICSE,CORE2023,A*,Yes,4612,,\n"
    "1412,International Symposium on Software Testing and Analysis,ISSTA,CORE2023,A,Yes,,,\n"
    "355,Conference on Agile Software Development,XP,CORE2023,B,Yes,,,\n"
)
OPENALEX_SOURCES = [
    {
        "display_name": "IEEE Transactions on Software Engineering",
        "alternate_titles": [],
        "listed_in": ["ccf-a", "jufo-3"],
    },
    {"display_name": "Creativity Research Journal", "alternate_titles": [], "listed_in": ["jufo-1"]},
]


@pytest.fixture(autouse=True)
def fresh_cache(monkeypatch):
    monkeypatch.setattr(openalex, "RETRY_WAITS", (0.0, 0.0, 0.0))
    venue_ranks.forget_index()
    yield
    venue_ranks.forget_index()


def _openalex_rows():
    return list(OPENALEX_SOURCES)


def _core_rows():
    return [line.split(",") for line in CORE_CSV.strip().splitlines()]


async def _load_lists(session):
    await session.execute(VenueRank.__table__.delete())  # whatever the database holds, only this test's lists
    return await venue_ranks.refresh(session, _core_rows(), _openalex_rows())


async def test_refresh_stores_the_lists_and_clears_old_tiers(session):
    ref = ExternalRef(title="old", venue="Anything", venue_tier=1, venue_rank="stale")
    session.add(ref)
    await session.flush()
    stored = await _load_lists(session)
    assert stored == await session.scalar(select(func.count()).select_from(VenueRank))
    assert stored >= 6  # 3 CORE titles + 3 acronyms + 2 journals
    await session.refresh(ref)
    assert (ref.venue_tier, ref.venue_rank) == (None, None)  # ranks again against the new lists
    assert not await venue_ranks.is_stale(session)


async def _age_lists(session):
    old = datetime.now(timezone.utc) - venue_ranks.REFRESH_AFTER - timedelta(days=1)
    await session.execute(VenueRank.__table__.update().values(refreshed_at=old))


async def test_an_empty_or_shrunken_download_keeps_the_old_lists(session):
    await _load_lists(session)
    await _age_lists(session)  # stale, so only the download's own guards can keep the lists
    before = await session.scalar(select(func.count()).select_from(VenueRank))
    assert await venue_ranks.refresh(session, [], []) == 0
    assert await venue_ranks.refresh(session, [], _openalex_rows()) == 0  # CORE answered a page, not its CSV
    assert await venue_ranks.refresh(session, _core_rows(), []) == 0
    assert await venue_ranks.refresh(session, _core_rows()[:1], _openalex_rows()[:1]) == 0  # under half the old set
    assert await session.scalar(select(func.count()).select_from(VenueRank)) == before


async def test_rank_unranked_uses_the_published_venue_first(session):
    await _load_lists(session)
    top = ExternalRef(title="a", venue="IEEE Transactions on Software Engineering", source_type="journal_article")
    published = ExternalRef(
        title="b",
        venue="arXiv (Cornell University)",
        source_type="preprint",
        published_venue="Proceedings of the 2019 International Symposium on Software Testing and Analysis",
    )
    predatory = ExternalRef(title="c", venue="International Journal of Information technology and Computer Engineering")
    session.add_all([top, published, predatory])
    await session.flush()
    while await venue_ranks.rank_unranked(session):
        pass
    for ref in (top, published, predatory):
        await session.refresh(ref)
    assert (top.venue_tier, top.venue_rank) == (1, "CCF A")
    assert (published.venue_tier, published.venue_rank) == (2, "CORE A")
    assert (predatory.venue_tier, predatory.venue_rank) == (5, "Unranked venue")


async def test_rank_unranked_waits_while_no_list_is_loaded(session, monkeypatch):
    async def empty_index(_session):
        return venue_ranks.VenueIndex({}, {})

    monkeypatch.setattr(venue_ranks, "current_index", empty_index)
    session.add(ExternalRef(title="waits", venue="Somewhere"))
    await session.flush()
    assert await venue_ranks.rank_unranked(session) == 0


async def test_check_unchecked_hits_matches_the_runs_query_and_skips_snowball_hits(session):
    _, (match, partial, snowballed) = await make_pool(session, [
        ("exploratory testing relies on tester creativity", None),
        ("load testing of web servers", None),
        ("nothing about it", None),
    ])  # fmt: skip
    snowballed.source_method = "snowball_backward"
    (await session.get(WorkspaceSearchRun, match.run_id)).query_text = "creativity testing"
    await session.flush()
    while await venue_ranks.check_unchecked_hits(session):
        pass
    for hit in (match, partial, snowballed):
        await session.refresh(hit)
    assert (match.query_match, partial.query_match, snowballed.query_match) == (True, False, None)


async def _best_pool(session):
    """found order a..f; tiers and matches set so best order is c, a, e, b, f, d."""
    workspace, hits = await make_pool(session, [("x", None)] * 6)
    a, b, c, d, e, f = hits
    tiers = {a: 2, b: 3, c: 1, d: 1, e: 2, f: None}
    for hit, tier in tiers.items():
        ref = await session.get(ExternalRef, hit.external_ref_id)
        ref.venue_tier = tier
        hit.query_match = True
    d.query_match = False  # top venue, but a partial match: after every full match
    e.suggestion_relevance = None
    a.suggestion_relevance = 4  # same tier as e: the higher AI score first
    await session.flush()
    return workspace, hits


async def test_best_sort_puts_full_matches_then_tier_then_ai_score_first(session):
    workspace, (a, b, c, d, e, f) = await _best_pool(session)
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert [i["id"] for i in items] == [c.id, a.id, e.id, b.id, f.id, d.id]
    assert items[0]["venue_tier"] == 1 and items[-1]["query_match"] is False


async def test_best_sort_pages_without_repeats_and_rejects_a_bad_cursor(session):
    workspace, _ = await _best_pool(session)
    seen, after = [], None
    while True:
        items, after = await search_hits.list_hits(session, workspace.id, limit=2, after=after, sort="best")
        seen += [i["id"] for i in items]
        if after is None:
            break
    full, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert seen == [i["id"] for i in full] and len(set(seen)) == 6
    with pytest.raises(InvalidInput):
        await search_hits.list_hits(session, workspace.id, after="WzEsIDAsIDBd", sort="best")


async def test_a_stored_search_hit_gets_its_tier_and_match_as_it_is_found(session):
    await _load_lists(session)
    _, (seed,) = await make_pool(session, [("seed", None)])
    run = await session.get(WorkspaceSearchRun, seed.run_id)
    run.query_text = '"software testing" creativity'
    await session.flush()
    on_topic = Candidate(
        title="Creativity in software testing",
        venue="International Conference on Software Engineering",
        sources=["openalex"],
        external_ids={"openalex": f"W{uuid.uuid4().int % 10**9}"},
    )
    off_topic = Candidate(
        title="Load testing",
        abstract="Servers under heavy load.",  # with an abstract, a miss is a real partial match
        venue="Creativity Research Journal",
        sources=["openalex"],
        external_ids={"openalex": f"W{uuid.uuid4().int % 10**9}"},
    )
    stored = await batch_fetch._store_candidates_as_hits(session, run, {"openalex": [on_topic, off_topic]})
    hits = (await session.execute(
        select(WorkspaceSearchHit, ExternalRef).join(ExternalRef, ExternalRef.id == WorkspaceSearchHit.external_ref_id)
        .where(WorkspaceSearchHit.id.in_(stored.hit_ids))
    )).all()  # fmt: skip
    by_title = {ref.title: (hit.query_match, ref.venue_tier, ref.venue_rank) for hit, ref in hits}
    assert by_title["Creativity in software testing"] == (True, 1, "CORE A*")
    assert by_title["Load testing"] == (False, 3, "JUFO 1")

    run.query_text = "load testing"  # a later search whose query fits the partial match
    await session.flush()
    await batch_fetch._store_candidates_as_hits(session, run, {"openalex": [off_topic]})
    partial = next(hit for hit, ref in hits if ref.title == "Load testing")
    await session.refresh(partial)
    assert partial.query_match is True


def _lists_transport(calls: list[str], flaky: set[str] = frozenset()):
    """CORE's CSV, and OpenAlex's listed sources: the two journals in the first works-count slice, none elsewhere.
    A request whose filter mentions one of `flaky` fails once with a 503 first."""
    failed: set[str] = set()

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        if request.url.host == "portal.core.edu.au":
            return httpx.Response(200, text=CORE_CSV)
        query = parse_qs(request.url.query.decode())
        works = query["filter"][0].rsplit(",", 1)[1]
        if works in flaky and works not in failed:
            failed.add(works)
            return httpx.Response(503)
        results = _openalex_rows() if works == "works_count:0-399" else []
        return httpx.Response(200, content=json.dumps({"results": results, "meta": {"count": len(results)}}))

    return httpx.MockTransport(handler)


@pytest.fixture
def job_session(session, monkeypatch):
    @contextlib.asynccontextmanager
    async def shared_session():
        yield session

    monkeypatch.setattr(job_module, "SessionLocal", shared_session)
    return session


async def test_the_job_downloads_stale_lists_then_ranks_and_checks(job_session):
    session = job_session
    await session.execute(VenueRank.__table__.delete())
    ref = ExternalRef(title="t", venue="IEEE Transactions on Software Engineering")
    session.add(ref)
    await session.flush()
    calls: list[str] = []
    result = await job_module.search_quality({"transport": _lists_transport(calls)})
    slices = len(venue_ranks.WORKS_SLICES)
    assert calls.count("api.openalex.org") == slices and calls.count("portal.core.edu.au") == 1
    await session.refresh(ref)
    assert ref.venue_tier == 1 and result["ranked"] >= 1

    calls.clear()  # fresh lists: no download the next hour
    await job_module.search_quality({"transport": _lists_transport(calls)})
    assert calls == []


async def test_the_job_keeps_ranking_when_the_download_fails(job_session):
    session = job_session
    await _load_lists(session)
    await _age_lists(session)
    session.add(ExternalRef(title="t", venue="Creativity Research Journal"))
    await session.flush()
    failing = httpx.MockTransport(lambda request: httpx.Response(503))
    result = await job_module.search_quality({"transport": failing})
    assert result["ranked"] >= 1  # the old lists still rank


async def test_find_papers_orders_full_matches_then_better_venues(session):
    from app.core.search.discovery import best_first

    await _load_lists(session)
    unranked = Candidate(title="Creativity in software testing", venue="Some Unknown Journal")
    top = Candidate(title="Creativity and software testing", venue="IEEE Transactions on Software Engineering")
    partial = Candidate(
        title="Software testing at scale",
        abstract="Running test suites.",
        venue="International Conference on Software Engineering",
    )
    preprint = Candidate(title="Creativity for software testing", venue="arXiv", source_type="preprint")
    ordered = await best_first(session, [unranked, partial, preprint, top], "creativity software testing")
    assert [c.title for c in ordered] == [top.title, preprint.title, unranked.title, partial.title]
    assert (ordered[0].venue_tier, ordered[0].venue_rank) == (1, "CCF A")


async def test_openalex_download_retries_a_failed_page_and_splits_a_slice_too_big_to_page():
    calls: list[str] = []
    async with httpx.AsyncClient(
        base_url="https://api.openalex.org", transport=_lists_transport(calls, flaky={"works_count:0-399"})
    ) as client:
        sources = await venue_ranks.fetch_openalex(client)
    assert [s["display_name"] for s in sources] == [s["display_name"] for s in OPENALEX_SOURCES]

    asked: list[str] = []

    def too_big_below_200(request: httpx.Request) -> httpx.Response:
        works = parse_qs(request.url.query.decode())["filter"][0].rsplit(",", 1)[1]
        asked.append(works)
        count = 10_001 if works == "works_count:0-399" else 0  # only the first slice is too big
        return httpx.Response(200, content=json.dumps({"results": [], "meta": {"count": count}}))

    async with httpx.AsyncClient(
        base_url="https://api.openalex.org", transport=httpx.MockTransport(too_big_below_200)
    ) as client:
        await venue_ranks.fetch_openalex(client)
    assert asked[:3] == ["works_count:0-399", "works_count:0-199", "works_count:200-399"]


async def test_a_page_that_keeps_failing_raises():
    async with httpx.AsyncClient(
        base_url="https://api.openalex.org", transport=httpx.MockTransport(lambda request: httpx.Response(503))
    ) as client:
        with pytest.raises(httpx.HTTPStatusError):
            await venue_ranks.fetch_openalex(client)


async def test_mcp_list_hits_best_first(session):
    from app.core.papers import pipeline_search

    workspace, (a, b, c, d, e, f) = await _best_pool(session)
    page = await pipeline_search.list_hits(session, workspace.name, best_first=True)
    assert [hit.id for hit in page.hits] == [c.id, a.id, e.id, b.id, f.id, d.id]
    assert (page.hits[0].venue_tier, page.hits[-1].query_match) == (1, False)
    found = await pipeline_search.list_hits(session, workspace.name)
    assert [hit.id for hit in found.hits] == [a.id, b.id, c.id, d.id, e.id, f.id]


async def test_a_second_refresh_while_the_lists_are_fresh_changes_nothing(session):
    """Two jobs that downloaded at once (a start-up run and the hourly one) must not both rewrite the lists."""
    await _load_lists(session)
    ref = ExternalRef(title="kept", venue="Creativity Research Journal", venue_tier=3, venue_rank="JUFO 1")
    session.add(ref)
    await session.flush()
    assert await venue_ranks.refresh(session, _core_rows(), _openalex_rows()) == 0
    await session.refresh(ref)
    assert (ref.venue_tier, ref.venue_rank) == (3, "JUFO 1")


async def test_a_hit_without_an_abstract_is_unknown_until_one_arrives(session):
    _, (no_abstract, title_says_it, with_abstract, blank) = await make_pool(session, [
        ("", None), ("", None), ("a study of load testing", None), ("   ", None),
    ])  # fmt: skip
    (await session.get(ExternalRef, title_says_it.external_ref_id)).title = "Creativity in software testing"
    (await session.get(WorkspaceSearchRun, no_abstract.run_id)).query_text = "creativity testing"
    await session.flush()
    assert await venue_ranks.check_unchecked_hits(session) == 4
    assert await venue_ranks.check_unchecked_hits(session) == 0  # whitespace is no abstract: never picked up again
    for hit in (no_abstract, title_says_it, with_abstract, blank):
        await session.refresh(hit)
    # no abstract: the title alone can say yes, never no
    verdicts = (no_abstract.query_match, title_says_it.query_match, with_abstract.query_match, blank.query_match)
    assert verdicts == (None, True, False, None)

    (await session.get(ExternalRef, no_abstract.external_ref_id)).abstract = "creative testers at work"
    await session.flush()
    while await venue_ranks.check_unchecked_hits(session):
        pass
    await session.refresh(no_abstract)
    assert no_abstract.query_match is True


async def test_best_order_is_links_then_match_known_unknown_partial_then_tier(session):
    """M92b: citation links lead, most first; then a confirmed match, an unknown (no abstract to judge), a partial
    match; tier only after both. Live showed top-venue unknowns crowding out confirmed matches when they tied."""
    workspace, hits = await make_pool(session, [("x", None)] * 6)
    confirmed, unknown, partial, two_links, five_links, snowballed = hits
    now = datetime.now(timezone.utc)
    for hit, match, tier in ((confirmed, True, 3), (unknown, None, 1), (partial, False, 1),
                             (two_links, None, 5), (five_links, False, 5), (snowballed, None, 4)):  # fmt: skip
        hit.query_match, hit.query_checked_at = match, now
        (await session.get(ExternalRef, hit.external_ref_id)).venue_tier = tier
    snowballed.query_checked_at, snowballed.source_method = None, "snowball_backward"  # no query: not unknown
    two_links.graph_links, five_links.graph_links = 2, 5
    await session.flush()
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    expected = [five_links, two_links, confirmed, snowballed, unknown, partial]  # same match bucket: tier 3 before 4
    assert [i["id"] for i in items] == [h.id for h in expected]

    seen, after = [], None
    while True:
        page, after = await search_hits.list_hits(session, workspace.id, limit=2, after=after, sort="best")
        seen += [i["id"] for i in page]
        if after is None:
            break
    assert seen == [h.id for h in expected]
