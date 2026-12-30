"""M92: hidden papers through the citation graph, scored by their links to the papers the owner trusts."""

import contextlib
import json
import uuid
from datetime import datetime, timezone
from urllib.parse import parse_qs

import httpx
import pytest
from sqlalchemy import select

from app.core.papers.paper_sources import SOURCES, SourceSettings
from app.core.search import citation_graph, search_hits
from app.core.search.prisma_export import prisma_export
from app.domain.errors import Conflict
from app.models import Paper, workspace_papers
from app.models.references import ExternalRef
from app.models.workspace import Workspace
from app.models.workspace_search import WorkspaceSearchHit, WorkspaceSearchRun
from app.providers import openalex
from app.workers import citation_graph as job_module

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

OA = "https://openalex.org/"


def work(work_id: str, *refs: str, **fields) -> dict:
    return {"id": OA + work_id, "referenced_works": [OA + r for r in refs], **fields}


# S1, S2, S3 are seeds. C1 cites two seeds and co-cites A; C2 cites one; C3 cites none (ignored); S2 citing S1 is a
# seed and never a result. A is cited by two seeds, B and C by one; D is only co-cited, so it has no link.
SEED_REFS = {"S1": ["A", "B"], "S2": ["A", "C"], "S3": []}
CITERS = [work("C1", "S1", "S2", "D", "A"), work("C2", "S1", "D"), work("C3", "E"), work("S2", "S1")]


@pytest.fixture(autouse=True)
def no_waits_and_openalex_on(monkeypatch):
    monkeypatch.setattr(openalex, "RETRY_WAITS", (0.0, 0.0, 0.0))
    on = SourceSettings(enabled=dict.fromkeys(SOURCES, True))

    async def sources_on(_session):
        return on

    monkeypatch.setattr(citation_graph.paper_sources, "get", sources_on)
    monkeypatch.setattr(job_module.paper_sources, "get", sources_on)


def test_score_ranks_by_links_to_the_seeds_then_co_citation():
    hits = citation_graph.score(SEED_REFS, CITERS)
    assert [h.work_id for h in hits] == ["A", "C1", "B", "C", "C2"]
    a, c1 = hits[0], hits[1]
    assert (a.cited_by_seeds, a.cites_seeds, a.links) == (2, 0, 2)
    assert (c1.cited_by_seeds, c1.cites_seeds) == (0, 2)
    assert a.cocited > 0 and c1.cocited == 0  # same links: co-citation breaks the tie
    assert "D" not in {h.work_id for h in hits} and not {"S1", "S2", "S3"} & {h.work_id for h in hits}


def test_a_citer_with_an_impossible_reference_list_is_ignored():
    bloated = work("X", "S1", "S2", "S3", *(f"R{i}" for i in range(citation_graph.MAX_CITER_REFS)))
    assert "X" not in {h.work_id for h in citation_graph.score(SEED_REFS, [*CITERS, bloated])}


def test_only_famous_papers_lose_rank():
    rank = citation_graph.rank_of
    assert rank(3, None) == rank(3, 0) == rank(3, 300) == 300  # under the line every paper keeps its links
    assert rank(4, 4800) == 200  # 16 times over it: half
    assert rank(6, 90_000) < rank(3, 40)  # six links to a paper everyone cites say less than three to a quiet one


def _graph_transport(calls: list[dict], works_meta: dict[str, dict] | None = None):
    """OpenAlex /works: `openalex_id:` filters answer the seeds' references (or metadata), `cites:` the citers."""

    def handler(request: httpx.Request) -> httpx.Response:
        query = parse_qs(request.url.query.decode())
        calls.append(query)
        filter_ = query["filter"][0]
        page = int(query.get("page", ["1"])[0])
        if filter_.startswith("openalex_id:"):
            ids = filter_.removeprefix("openalex_id:").split("|")
            if "referenced_works" == query.get("select", [""])[0].split(",")[-1]:
                results = [work(i, *SEED_REFS.get(i, [])) for i in ids]
            else:
                results = [(works_meta or {})[i] for i in ids if i in (works_meta or {})]
        else:
            cited = set(filter_.removeprefix("cites:").split("|"))
            results = [w for w in CITERS if {r.rsplit("/", 1)[-1] for r in w["referenced_works"]} & cited]
            results = results if page == 1 else []
        return httpx.Response(200, content=json.dumps({"results": results, "meta": {"count": len(results)}}))

    return httpx.MockTransport(handler)


async def test_gather_reads_the_seeds_references_and_the_works_citing_them():
    calls: list[dict] = []
    async with httpx.AsyncClient(base_url="https://api.openalex.org", transport=_graph_transport(calls)) as http:
        gathered = await citation_graph.gather(http, ["S1", "S2", "S3"])
    assert gathered.seed_refs == SEED_REFS
    assert {c["id"].rsplit("/", 1)[-1] for c in gathered.citers} == {"C1", "C2", "S2"}
    assert gathered.calls == len(calls) == 2  # one batch of seeds each way, one page each


def _meta(work_id: str, title: str, venue: str = "Journal of Systems and Software") -> dict:
    return {
        "id": OA + work_id, "title": title, "publication_year": 2024, "type": "article",
        "primary_location": {"source": {"display_name": venue}}, "authorships": [],
    }  # fmt: skip


async def _workspace_with_seeds(session, n: int = 3, seeds=("S1", "S2", "S3")) -> Workspace:
    workspace = Workspace(name=f"Graph {uuid.uuid4().hex[:8]}")
    session.add(workspace)
    await session.flush()
    for seed in seeds[:n]:
        paper = Paper(title=f"seed {seed}", openalex_id=seed)
        session.add(paper)
        await session.flush()
        await session.execute(workspace_papers.insert().values(workspace_id=workspace.id, paper_id=paper.id))
    await session.flush()
    return workspace


async def test_seeds_are_library_papers_and_hits_marked_relevant(session):
    workspace = await _workspace_with_seeds(session, 2)
    run = WorkspaceSearchRun(
        workspace_id=workspace.id, query_text="q", filters_json={}, query_overrides_json={}, sources_json=[],
        status="exhausted", started_at=datetime.now(timezone.utc), stats_json={},
    )  # fmt: skip
    session.add(run)
    await session.flush()
    for oa, status in (("H1", "relevant"), ("H2", "not_relevant"), ("H3", None)):
        ref = ExternalRef(title=oa, external_ids={"openalex": oa})
        session.add(ref)
        await session.flush()
        session.add(WorkspaceSearchHit(
            workspace_id=workspace.id, run_id=run.id, external_ref_id=ref.id, source_method="database_search",
            normalized_title=oa, first_seen_at=datetime.now(timezone.utc), stage1_status=status,
        ))  # fmt: skip
    await session.flush()
    seeds = await citation_graph.seed_ids(session, workspace.id)
    assert seeds[0] == "H1" and sorted(seeds) == ["H1", "S1", "S2"]  # the owner's own judgement first


async def test_start_needs_two_seeds_and_openalex_on(session, monkeypatch):
    lonely = await _workspace_with_seeds(session, 1, seeds=("L1",))
    with pytest.raises(Conflict, match="two papers"):
        await citation_graph.start(session, lonely.id)

    workspace = await _workspace_with_seeds(session, 3)
    off = SourceSettings(enabled={**dict.fromkeys(SOURCES, True), "openalex": False})

    async def sources_off(_session):
        return off

    monkeypatch.setattr(citation_graph.paper_sources, "get", sources_off)
    with pytest.raises(Conflict, match="OpenAlex is off"):
        await citation_graph.start(session, workspace.id)


@pytest.fixture
def job_session(session, monkeypatch):
    @contextlib.asynccontextmanager
    async def shared_session():
        yield session

    monkeypatch.setattr(job_module, "SessionLocal", shared_session)
    return session


async def test_the_job_stores_linked_papers_as_hits_strongest_first(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    run = await citation_graph.start(session, workspace.id)
    meta = {w: _meta(w, f"Paper {w}") for w in ("A", "B", "C", "C1", "C2")}
    calls: list[dict] = []
    await job_module.citation_graph_search({"transport": _graph_transport(calls, meta)}, str(run.id))

    await session.refresh(run)
    assert run.status == "exhausted"
    assert run.stats_json["graph"]["seeds"] == 3 and run.stats_json["graph"]["stored"] == 5
    rows = (await session.execute(
        select(WorkspaceSearchHit, ExternalRef).join(ExternalRef, ExternalRef.id == WorkspaceSearchHit.external_ref_id)
        .where(WorkspaceSearchHit.run_id == run.id).order_by(WorkspaceSearchHit.first_seen_at)
    )).all()  # fmt: skip
    assert [ref.title for _, ref in rows] == ["Paper A", "Paper C1", "Paper B", "Paper C", "Paper C2"]
    assert [hit.graph_links for hit, _ in rows] == [2, 2, 1, 1, 1]
    assert {hit.source_method for hit, _ in rows} == {"citation_graph"}
    assert {hit.query_match for hit, _ in rows} == {None}  # no query to match

    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert [i["title"] for i in items[:2]] == ["Paper A", "Paper C1"]  # two links: ahead of one
    assert items[0]["graph_links"] == 2

    prisma = await prisma_export(session, workspace.id, None)
    assert prisma.identified == 5 and prisma.identified_databases == 0  # citation searching, not databases
    assert prisma.citation_searching == [{"level": 1, "identified": 5, "relevant": 0}]


async def test_a_famous_paper_is_stored_and_listed_after_quieter_ones_with_its_true_link_count(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    run = await citation_graph.start(session, workspace.id)
    meta = {
        w: _meta(w, f"Paper {w}") | {"cited_by_count": 50_000 if w == "A" else 3} for w in ("A", "B", "C", "C1", "C2")
    }
    await job_module.citation_graph_search({"transport": _graph_transport([], meta)}, str(run.id))
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert [i["title"] for i in items] == ["Paper C1", "Paper B", "Paper C", "Paper C2", "Paper A"]
    assert items[-1]["graph_links"] == 2
    paged, after = [], None
    while True:
        page, after = await search_hits.list_hits(session, workspace.id, limit=2, after=after, sort="best")
        paged += [i["title"] for i in page]
        if after is None:
            break
    assert paged == [i["title"] for i in items]


async def test_a_later_run_with_equal_links_refreshes_the_rank(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    for cited_by in (3, 50_000):  # the paper became famous between two searches
        run = await citation_graph.start(session, workspace.id)
        meta = {"A": _meta("A", "Paper A") | {"cited_by_count": cited_by}}
        await job_module.citation_graph_search({"transport": _graph_transport([], meta)}, str(run.id))
    hit = await session.scalar(select(WorkspaceSearchHit).where(WorkspaceSearchHit.workspace_id == workspace.id))
    await session.refresh(hit)
    assert (hit.graph_links, hit.graph_rank) == (2, citation_graph.rank_of(2, 50_000))


async def test_a_quieter_paper_takes_the_place_of_a_famous_one_at_the_cut(job_session, monkeypatch):
    session = job_session
    monkeypatch.setattr(citation_graph, "KEEP", 1)
    workspace = await _workspace_with_seeds(session)
    run = await citation_graph.start(session, workspace.id)
    meta = {w: _meta(w, f"Paper {w}") | {"cited_by_count": 50_000 if w == "A" else 3} for w in ("A", "C1")}
    await job_module.citation_graph_search({"transport": _graph_transport([], meta)}, str(run.id))
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    assert [i["title"] for i in items] == ["Paper C1"]


async def test_a_keyword_hit_the_graph_reaches_gains_its_links(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    keyword_run = WorkspaceSearchRun(
        workspace_id=workspace.id, query_text="paper", filters_json={}, query_overrides_json={}, sources_json=[],
        status="exhausted", started_at=datetime.now(timezone.utc), stats_json={},
    )  # fmt: skip
    session.add(keyword_run)
    ref = ExternalRef(title="Paper A", external_ids={"openalex": "A"})
    session.add(ref)
    await session.flush()
    found = WorkspaceSearchHit(
        workspace_id=workspace.id, run_id=keyword_run.id, external_ref_id=ref.id, source_method="database_search",
        normalized_title="paper a", first_seen_at=datetime.now(timezone.utc), stage1_status="maybe",
    )  # fmt: skip
    session.add(found)
    await session.flush()
    run = await citation_graph.start(session, workspace.id)
    meta = {w: _meta(w, f"Paper {w}") for w in ("A", "B", "C", "C1", "C2")}
    await job_module.citation_graph_search({"transport": _graph_transport([], meta)}, str(run.id))
    await session.refresh(found)
    assert (found.graph_links, found.stage1_status, found.source_method) == (2, "maybe", "database_search")


async def test_gather_counts_a_work_citing_seeds_in_two_batches_once(monkeypatch):
    monkeypatch.setattr(citation_graph, "OR_BATCH", 1)  # S1, S2 and S3 each their own batch; C1 cites S1 and S2
    async with httpx.AsyncClient(base_url="https://api.openalex.org", transport=_graph_transport([])) as http:
        gathered = await citation_graph.gather(http, ["S1", "S2", "S3"])
    ids = [c["id"] for c in gathered.citers]
    assert len(ids) == len(set(ids))


async def test_any_error_ends_the_run_as_failed(job_session, monkeypatch):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    run = await citation_graph.start(session, workspace.id)

    async def broken(*_args):
        raise RuntimeError("disk full")

    monkeypatch.setattr(job_module.citation_graph, "fill", broken)
    await job_module.citation_graph_search({"transport": _graph_transport([])}, str(run.id))
    await session.refresh(run)
    assert run.status == "failed" and "disk full" in run.stats_json["graph"]["error"]


async def test_a_failing_graph_run_is_marked_failed(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    run = await citation_graph.start(session, workspace.id)
    failing = httpx.MockTransport(lambda request: httpx.Response(503))
    await job_module.citation_graph_search({"transport": failing}, str(run.id))
    await session.refresh(run)
    assert (run.status, run.stats_json["graph"]["error"]) == ("failed", "it answered HTTP 503, try again later")


async def test_the_api_starts_a_graph_run_and_queues_it(client, session, arq):
    workspace = await _workspace_with_seeds(session)
    response = await client.post(f"/api/workspaces/{workspace.id}/search/graph")
    assert response.status_code == 201
    body = response.json()
    assert (body["status"], body["query_text"]) == ("running", "Through citations from 3 of your papers")
    assert arq.jobs[-1] == ("citation_graph_search", body["id"])

    lonely = await _workspace_with_seeds(session, 1, seeds=("L1",))
    refused = await client.post(f"/api/workspaces/{lonely.id}/search/graph")
    assert refused.status_code == 409 and "two papers" in refused.text


async def test_mcp_find_through_citations_starts_and_queues(session, monkeypatch):
    from app.core.papers import pipeline_search
    from app.core.platform import queue
    from tests.conftest import FakeArq

    pool = FakeArq()
    monkeypatch.setattr(queue, "_pool", pool)
    workspace = await _workspace_with_seeds(session)
    run = await pipeline_search.find_through_citations(session, workspace.name)
    assert run.status == "running" and pool.jobs == [("citation_graph_search", str(run.id))]


BIB = """@article{a, title={One}, doi = {10.1/One}},
@inproceedings{b, title={Two}, doi={https://doi.org/10.1/two}, url={https://doi.org/10.1/two}}
@misc{c, title={No identifier}}"""


@pytest.mark.parametrize(
    ("text", "dois"),
    [
        (BIB, ["10.1000/one", "10.1000/two"]),
        ("10.1000/a,10.1000/b; https://doi.org/10.1000/C.", ["10.1000/a", "10.1000/b", "10.1000/c"]),
        ("code review 2024", []),
        ("10.1016/s0140-6736(20)30367-6 10.1000/x|y", ["10.1016/s0140-6736(20)30367-6", "10.1000/x"]),
    ],
)
def test_dois_are_read_from_a_bib_or_a_pasted_list(text, dois):
    assert citation_graph.pasted_dois(text.replace("10.1/", "10.1000/")) == dois


def _pasted_transport(known: dict[str, str]):
    """_graph_transport that also answers `doi:` lookups for the DOIs it knows."""
    meta = {w: _meta(w, f"Paper {w}") for w in ("S1", "S2", "S3", "A", "B", "C", "C1", "C2")}
    graph = _graph_transport([], meta).handler

    def handler(request: httpx.Request) -> httpx.Response:
        filter_ = parse_qs(request.url.query.decode())["filter"][0]
        if not filter_.startswith("doi:"):
            return graph(request)
        found = [{"id": OA + known[d]} for d in filter_.removeprefix("doi:").split("|") if d in known]
        return httpx.Response(200, content=json.dumps({"results": found, "meta": {"count": len(found)}}))

    return httpx.MockTransport(handler)


async def test_a_pasted_list_becomes_results_with_its_neighbours_and_claims_no_links_to_own_papers(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session, 0)
    run = await citation_graph.start(session, workspace.id, "10.1000/s1 10.1000/s2 10.1000/unknown")
    assert run.query_text == "Through citations from 3 pasted papers"
    transport = _pasted_transport({"10.1000/s1": "S1", "10.1000/s2": "S2"})
    await job_module.citation_graph_search({"transport": transport}, str(run.id))
    await session.refresh(run)
    assert (run.status, run.query_text) == ("exhausted", "Through citations from 2 of 3 pasted papers")
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    titles = [i["title"] for i in items]
    assert set(titles[:2]) == {"Paper S1", "Paper S2"} and {"Paper A", "Paper C1"} <= set(titles)
    assert {i["graph_links"] for i in items} == {None}


async def test_a_pasted_list_never_lowers_a_paper_linked_to_the_owners_own(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    own = await citation_graph.start(session, workspace.id)
    await job_module.citation_graph_search({"transport": _pasted_transport({})}, str(own.id))
    pasted = await citation_graph.start(session, workspace.id, "10.1000/s1 10.1000/s3")
    transport = _pasted_transport({"10.1000/s1": "S1", "10.1000/s3": "S3"})
    await job_module.citation_graph_search({"transport": transport}, str(pasted.id))
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    a = next(i for i in items if i["title"] == "Paper A")
    hit = await session.get(WorkspaceSearchHit, a["id"], populate_existing=True)
    assert (hit.graph_links, hit.graph_rank) == (2, 200)


async def test_too_few_pasted_papers_is_said_in_words(job_session, client):
    session = job_session
    workspace = await _workspace_with_seeds(session, 0)
    refused = await client.post(f"/api/workspaces/{workspace.id}/search/graph", json={"references": "10.1000/s1"})
    assert refused.status_code == 409 and "at least two DOIs" in refused.text
    run = await citation_graph.start(session, workspace.id, "10.1000/s1 10.1000/x")
    await job_module.citation_graph_search({"transport": _pasted_transport({"10.1000/s1": "S1"})}, str(run.id))
    await session.refresh(run)
    assert run.status == "failed"
    assert run.stats_json["graph"]["error"] == "it knows 1 of the 2 pasted papers, and at least two are needed"


async def test_a_search_from_own_papers_never_lowers_a_pasted_one(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    pasted = await citation_graph.start(session, workspace.id, "10.1000/a 10.1000/s3")
    transport = _pasted_transport({"10.1000/a": "A", "10.1000/s3": "S3"})
    await job_module.citation_graph_search({"transport": transport}, str(pasted.id))
    own = await citation_graph.start(session, workspace.id)
    await job_module.citation_graph_search({"transport": _pasted_transport({})}, str(own.id))
    items, _ = await search_hits.list_hits(session, workspace.id, sort="best")
    a = next(i for i in items if i["title"] == "Paper A")
    hit = await session.get(WorkspaceSearchHit, a["id"], populate_existing=True)
    assert (hit.graph_links, hit.graph_rank) == (2, citation_graph.PASTED_RANK)


async def test_a_dropped_answer_for_the_papers_details_is_asked_again(job_session):
    session = job_session
    workspace = await _workspace_with_seeds(session)
    answers, dropped = _pasted_transport({}), []

    def handler(request: httpx.Request) -> httpx.Response:
        if "abstract_inverted_index" in str(request.url) and not dropped:
            dropped.append(request)
            raise httpx.ReadTimeout("slow", request=request)
        return answers.handler(request)

    run = await citation_graph.start(session, workspace.id)
    await job_module.citation_graph_search({"transport": httpx.MockTransport(handler)}, str(run.id))
    await session.refresh(run)
    assert dropped and run.status == "exhausted"
