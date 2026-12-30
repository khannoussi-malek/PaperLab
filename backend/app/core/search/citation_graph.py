"""Find through citations (M92): papers keyword search misses (other words, another field, a query that never
named them), found from the papers the owner already trusts, the seeds: the workspace's library and the hits marked
relevant.

A paper scores by its links to the seeds: how many seeds cite it, plus how many seeds it cites. Ties go to
co-citation: works that cite it together with seeds, weighted by how many seeds each such work cites over the square
root of its reference count (a broad review co-cites everything). Measured on SE Creativity (2026-12-17, half the
trusted papers as seeds): 26 of the other 96 in the top 100, against 9 for the keyword pool in best order and 1 for
raw co-citation counts. Coupling through the seeds' shared references found none and was dropped.

Papers everyone cites link to every set of seeds, so links to them say little: rank_of() lowers them.

All from OpenAlex (CC0), keyless: page paging only, ~40 list calls ($0.0001 each) for 100 seeds.
"""

import math
import re
import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone

import httpx
from sqlalchemy import case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.papers import paper_sources
from app.core.search.batch_fetch import HitOrigin, _store_candidates_as_hits
from app.core.search.from_indexes import from_work
from app.core.workspaces import workspaces
from app.domain.doi import normalize_doi
from app.domain.errors import Conflict
from app.models import Paper, workspace_papers
from app.models.references import ExternalRef
from app.models.workspace_search import WorkspaceSearchHit, WorkspaceSearchRun
from app.providers import openalex

SEED_CAP = 200
MIN_SEEDS = 2
OR_BATCH = 50  # ids per OpenAlex OR filter (its limit is 100)
PAGE = 200
CITERS_PER_BATCH = 5000  # works citing a batch of seeds, most cited first: reached 66 of 96 held-out papers
KEEP = 300  # strongest results stored as hits
CONSIDERED = 600  # by links alone, before their citation counts are known: famous ones among them make room
FAMOUS = 300  # citations up to which a paper keeps its full rank
# A citing work listing more references than this is OpenAlex mis-parsing, not a review: a Malay case study with 472
# "references" citing 14 seeds topped the first live run. Ignoring them kept recall the same (11/27/32, 2026-12-17).
MAX_CITER_REFS = 300
SELECT = "id,referenced_works"
SOURCE_METHOD = "citation_graph"
PASTED_RANK = 300  # a paper on the pasted list itself counts like three links
_PASTED_DOI = re.compile(r"10\.\d{4,9}/[^\s{}\"<>|]+")


class UnknownPapers(ValueError):
    """OpenAlex doesn't know enough of the pasted papers; the message says how many, in words for the run."""


def short_id(url: str) -> str:
    """ "https://openalex.org/W123" -> "W123"."""
    return url.rsplit("/", 1)[-1]


def rank_of(links: int, cited_by: int | None) -> int:
    """links x 100, lowered by the fourth root of how far over FAMOUS citations the paper is. Measured 2026-12-29
    on 7 workspaces (later papers held out) and 4 (random half held out): papers over 5,000 citations left the top
    25 (15 before, none after) and the top 100 held as many trusted papers as before (91 against 84). Lowering every
    cited paper instead filled a large workspace's top 100 with uncited ones: 3 trusted papers left of 14."""
    return round(100 * links * min(1.0, FAMOUS / max(cited_by or 0, 1)) ** 0.25)


def _refs(work: dict) -> set[str]:
    return {short_id(r) for r in work.get("referenced_works") or ()}


@dataclass(frozen=True)
class GraphHit:
    work_id: str
    cited_by_seeds: int
    cites_seeds: int
    cocited: float

    @property
    def links(self) -> int:
        return self.cited_by_seeds + self.cites_seeds


@dataclass(frozen=True)
class Gathered:
    seed_refs: dict[str, list[str]]  # every seed -> what it cites ([] when OpenAlex has no list)
    citers: list[dict]  # works citing a seed, each with referenced_works
    calls: int


def score(seed_refs: dict[str, list[str]], citers: list[dict]) -> list[GraphHit]:
    """Every non-seed with at least one link to the seeds, most links first, then co-citation, then id."""
    seeds = set(seed_refs)
    cited_by = Counter(ref for refs in seed_refs.values() for ref in set(refs) if ref not in seeds)
    cites: dict[str, int] = {}
    cocited: defaultdict[str, float] = defaultdict(float)
    for work in citers:
        refs, work_id = _refs(work), short_id(work["id"])
        linked = len(refs & seeds)
        if not linked or work_id in seeds or len(refs) > MAX_CITER_REFS:
            continue
        cites[work_id] = max(cites.get(work_id, 0), linked)
        for ref in refs - seeds:
            cocited[ref] += linked / math.sqrt(len(refs))
    hits = [GraphHit(w, cited_by.get(w, 0), cites.get(w, 0), cocited.get(w, 0.0)) for w in {*cited_by, *cites}]
    return sorted(hits, key=lambda h: (-h.links, -h.cocited, h.work_id))


async def _works(
    http: httpx.AsyncClient, filter_: str, cap: int, sort: str | None = None, fields: str = SELECT
) -> tuple[list[dict], int]:
    """Up to `cap` works for one filter, paged; (works, list calls made)."""
    works: list[dict] = []
    calls = 0
    for page in range(1, math.ceil(min(cap, openalex.PAGED_MAX) / PAGE) + 1):
        params = {"filter": filter_, "per_page": PAGE, "page": page, "select": fields}
        body = await openalex.get_json_retrying(http, "/works", {**params, **({"sort": sort} if sort else {})})
        calls += 1
        works.extend(body["results"])
        if len(body["results"]) < PAGE or len(works) >= cap:
            break
    return works[:cap], calls


def _batches(ids: list[str]) -> list[str]:
    return ["|".join(ids[start : start + OR_BATCH]) for start in range(0, len(ids), OR_BATCH)]


async def gather(http: httpx.AsyncClient, seeds: list[str]) -> Gathered:
    """The seeds' references and the works citing the seeds."""
    seed_refs: dict[str, list[str]] = dict.fromkeys(seeds, [])
    citers: list[dict] = []
    calls = 0
    for batch in _batches(seeds):
        works, n = await _works(http, f"openalex_id:{batch}", OR_BATCH)
        calls += n
        seed_refs.update({short_id(w["id"]): sorted(_refs(w)) for w in works if short_id(w["id"]) in seed_refs})
    for batch in _batches(seeds):
        works, n = await _works(http, f"cites:{batch}", CITERS_PER_BATCH, sort="cited_by_count:desc")
        citers.extend(works)
        calls += n
    unique = list({short_id(w["id"]): w for w in citers}.values())  # a work citing seeds in two batches counts once
    return Gathered({seed: list(refs) for seed, refs in seed_refs.items()}, unique, calls)


async def seed_ids(session: AsyncSession, workspace_id: uuid.UUID) -> list[str]:
    """OpenAlex ids of the hits marked relevant and the workspace's library papers, relevant first (the owner's own
    judgement survives the cap), at most SEED_CAP.
    ponytail: a paper with only a DOI is left out; a /works/doi: lookup could add it."""
    library = await session.scalars(
        select(Paper.openalex_id)
        .join(workspace_papers, workspace_papers.c.paper_id == Paper.id)
        .where(workspace_papers.c.workspace_id == workspace_id, Paper.openalex_id.is_not(None))
    )
    relevant = await session.scalars(
        select(ExternalRef.external_ids["openalex"].astext)
        .join(WorkspaceSearchHit, WorkspaceSearchHit.external_ref_id == ExternalRef.id)
        .where(
            WorkspaceSearchHit.workspace_id == workspace_id,
            WorkspaceSearchHit.stage1_status == "relevant",
            ExternalRef.external_ids.has_key("openalex"),
        )
    )
    relevant_ids, library_ids = list(relevant), list(library)
    return list(dict.fromkeys(short_id(i) for i in [*relevant_ids, *library_ids] if i))[:SEED_CAP]


def pasted_dois(text: str) -> list[str]:
    """The distinct DOIs in a pasted list or .bib, in order, at most SEED_CAP. One holding a comma can't be asked for
    (OpenAlex reads it as the next filter) and is left out."""
    found = (normalize_doi(m.group()) for m in _PASTED_DOI.finditer(text.replace(",10.", " 10.")))
    return [doi for doi in dict.fromkeys(found) if doi and "," not in doi][:SEED_CAP]


async def start(session: AsyncSession, workspace_id: uuid.UUID, references: str | None = None) -> WorkspaceSearchRun:
    """A running graph run for the worker to fill, from the workspace's own papers or from pasted `references`;
    Conflict when there is nothing to start from."""
    await workspaces.require_writable(session, workspace_id)
    if references is not None:
        dois = pasted_dois(references)
        if len(dois) < MIN_SEEDS:
            raise Conflict("Paste at least two DOIs, or a .bib whose entries have them.")
        name, graph = f"Through citations from {len(dois)} pasted papers", {"seeds": len(dois), "dois": dois}
    else:
        seeds = await seed_ids(session, workspace_id)
        if len(seeds) < MIN_SEEDS:
            raise Conflict(
                "Find through citations needs at least two papers in this workspace, or results marked relevant."
            )
        name, graph = f"Through citations from {len(seeds)} of your papers", {"seeds": len(seeds)}
    if not (await paper_sources.get(session)).enabled["openalex"]:
        raise Conflict("OpenAlex is off. Turn it on in Settings → Paper sources to find through citations.")
    run = WorkspaceSearchRun(
        workspace_id=workspace_id, query_text=name, filters_json={}, query_overrides_json={},
        sources_json=["openalex"], status="running", started_at=datetime.now(timezone.utc),
        stats_json={"graph": graph},
    )  # fmt: skip
    session.add(run)
    await session.commit()
    return run


async def _mark_links(session: AsyncSession, workspace_id: uuid.UUID, hits: list[tuple[GraphHit, int]]) -> None:
    """Every pool hit for these works keeps its strongest link count, whichever run found it first. One without a
    count may hold a rank from a pasted list, which these links don't lower."""
    for hit, rank in hits:
        ref_ids = select(ExternalRef.id).where(ExternalRef.external_ids["openalex"].astext == hit.work_id)
        await session.execute(
            update(WorkspaceSearchHit)
            .where(WorkspaceSearchHit.workspace_id == workspace_id, WorkspaceSearchHit.external_ref_id.in_(ref_ids))
            .where((WorkspaceSearchHit.graph_links <= hit.links) | WorkspaceSearchHit.graph_links.is_(None))
            .values(
                graph_links=hit.links,
                graph_rank=case(
                    (WorkspaceSearchHit.graph_links.is_(None), func.greatest(WorkspaceSearchHit.graph_rank, rank)),
                    else_=rank,
                ),
            )
        )


async def _raise_ranks(session: AsyncSession, workspace_id: uuid.UUID, ranks: dict[str, int]) -> None:
    """Pasted papers and their neighbours move up, but gain no link count: they are not linked to the owner's own."""
    held = func.coalesce(WorkspaceSearchHit.graph_rank, WorkspaceSearchHit.graph_links * 100, 0)
    for work_id, rank in ranks.items():
        ref_ids = select(ExternalRef.id).where(ExternalRef.external_ids["openalex"].astext == work_id)
        await session.execute(
            update(WorkspaceSearchHit)
            .where(WorkspaceSearchHit.workspace_id == workspace_id, WorkspaceSearchHit.external_ref_id.in_(ref_ids))
            .values(graph_rank=func.greatest(held, rank))
        )


async def _pasted_ids(http: httpx.AsyncClient, dois: list[str]) -> tuple[list[str], int]:
    """(OpenAlex ids of the pasted DOIs it knows, list calls made). ValueError when it knows too few to go on."""
    ids: dict[str, None] = {}
    calls = 0
    for batch in _batches(dois):
        works, n = await _works(http, f"doi:{batch}", PAGE)
        ids |= dict.fromkeys(short_id(w["id"]) for w in works)
        calls += n
    if len(ids) < MIN_SEEDS:
        raise UnknownPapers(f"it knows {len(ids)} of the {len(dois)} pasted papers, and at least two are needed")
    return list(ids), calls


async def fill(session: AsyncSession, http: httpx.AsyncClient, run: WorkspaceSearchRun) -> dict:
    """Gathers, scores and stores the run's results, strongest first so found order follows strength. Its stats.
    A run from pasted DOIs stores those papers too: whoever listed them chose them."""
    dois = run.stats_json.get("graph", {}).get("dois")
    seeds, calls = await _pasted_ids(http, dois) if dois else (await seed_ids(session, run.workspace_id), 0)
    gathered = await gather(http, seeds)
    hits = score(gathered.seed_refs, gathered.citers)[:CONSIDERED]
    asked = [*(seeds if dois else []), *(h.work_id for h in hits)]
    works: dict[str, dict] = {}
    for batch in _batches(asked):
        found, n = await _works(http, f"openalex_id:{batch}", OR_BATCH, fields=openalex.WORK_FIELDS)
        works |= {short_id(w["id"]): w for w in found}
        calls += n
    ranked = [(h, rank_of(h.links, works[h.work_id].get("cited_by_count"))) for h in hits if h.work_id in works]
    kept = sorted(ranked, key=lambda pair: -pair[1])[:KEEP]  # stable: equal ranks keep score()'s order
    chosen = dict.fromkeys((i for i in seeds if i in works), PASTED_RANK) if dois else {}
    ranks = chosen | {h.work_id: rank for h, rank in kept}
    origin = HitOrigin(source_method=SOURCE_METHOD, kind="search")
    stored = await _store_candidates_as_hits(session, run, {"openalex": [from_work(works[i]) for i in ranks]}, origin)
    if dois:
        await _raise_ranks(session, run.workspace_id, ranks)
        run.query_text = f"Through citations from {len(seeds)} of {len(dois)} pasted papers"
    else:
        await _mark_links(session, run.workspace_id, kept)
    return {
        "seeds": len(seeds), "citers": len(gathered.citers), "linked": len(hits), "stored": len(ranks),
        "new_hits": stored.new_hits,
        "calls": calls + gathered.calls,
    }  # fmt: skip
