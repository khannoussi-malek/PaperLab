"""The venue ranking lists and where they are applied (M91): downloaded from CORE and OpenAlex into venue_ranks, then
used to give every reference its tier and to check search hits against their query (core/search/venue_tier.py,
core/search/query_match.py hold the rules).

Downloads cost little: CORE is one CSV, OpenAlex ~155 list pages of 200 sources ($0.0001 each; $0.10 free a day).
"""

import asyncio
import csv
import io
import math
import time
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import delete, func, insert, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.search import query_match
from app.core.search.venue_tier import LISTS, Rank, VenueIndex, build_index, core_entries, openalex_entries, rank_of
from app.models.references import ExternalRef
from app.models.venue_rank import VenueRank
from app.models.workspace_search import WorkspaceSearchHit, WorkspaceSearchRun

CORE_URL = "https://portal.core.edu.au/conf-ranks/?search=&by=all&source=CORE2023&sort=arank&page=1&do=Export"
OPENALEX_FILTER = "listed_in:" + "|".join(LISTS)
OPENALEX_PAGE = 200
PAGED_MAX = 10_000  # OpenAlex's page × per_page limit
# ~30.5k listed sources on 2026-12-17: 8.7k, 6.2k, 4.3k, 7.4k, 4.0k per slice; one that outgrows PAGED_MAX splits
WORKS_SLICES = ((0, 399), (400, 899), (900, 1499), (1500, 4999), (5000, None))
REFRESH_AFTER = timedelta(days=120)
KEEP_SHARE = 0.5  # a new download under half the stored keys is a broken one, not a smaller list
BATCH = 5000
RETRY_WAITS = (2.0, 10.0, 30.0)  # seconds before each retry of one page
RETRY_STATUSES = {429, 500, 502, 503, 504}
_INSERT_CHUNK = 5000
_CACHE_SECONDS = 600

_cache: tuple[float, VenueIndex] | None = None


async def fetch_core(client: httpx.AsyncClient) -> list[list[str]]:
    response = await client.get(CORE_URL)
    response.raise_for_status()
    return list(csv.reader(io.StringIO(response.text)))


async def _get_json(client: httpx.AsyncClient, url: str, params: dict) -> dict:
    """One list page, tried again after a dropped connection, a timeout, a 429 or a 5xx: ~155 pages in a row met
    each of those on a home network (2026-12-17), and one blip used to throw the whole download away."""
    for wait in (*RETRY_WAITS, None):
        try:
            response = await client.get(url, params=params)
            if response.status_code not in RETRY_STATUSES or wait is None:
                response.raise_for_status()
                return response.json()
        except httpx.TransportError:
            if wait is None:
                raise
        await asyncio.sleep(wait)
    raise AssertionError("unreachable")  # the last attempt returns or raises


async def _sources_page(client: httpx.AsyncClient, lo: int, hi: int | None, page: int) -> dict:
    works = f"works_count:{lo}-{hi}" if hi is not None else f"works_count:>{lo - 1}"
    return await _get_json(client, "/sources", {
        "filter": f"{OPENALEX_FILTER},{works}", "per_page": OPENALEX_PAGE, "page": page,
        "select": "display_name,alternate_titles,listed_in",
    })  # fmt: skip


async def _sources_slice(client: httpx.AsyncClient, lo: int, hi: int | None) -> list[dict]:
    """The listed sources with lo..hi works (hi None: no upper bound), split in two while too many to page."""
    first = await _sources_page(client, lo, hi, 1)
    count = first["meta"]["count"]
    if count > PAGED_MAX:
        mid = (lo + hi) // 2 if hi is not None else lo * 4
        if mid > lo:
            return [*await _sources_slice(client, lo, mid), *await _sources_slice(client, mid + 1, hi)]
    sources = list(first["results"])
    for page in range(2, math.ceil(min(count, PAGED_MAX) / OPENALEX_PAGE) + 1):
        sources.extend((await _sources_page(client, lo, hi, page))["results"])
    return sources


async def fetch_openalex(client: httpx.AsyncClient) -> list[dict]:
    """Every source on one of the lists. Without a key OpenAlex pages only by `page`, up to PAGED_MAX results per
    filter (cursor paging needs a key, 2026-12-17), so the ~30k sources come in slices by works count."""
    sources: list[dict] = []
    for lo, hi in WORKS_SLICES:
        sources.extend(await _sources_slice(client, lo, hi))
    return sources


async def is_stale(session: AsyncSession) -> bool:
    oldest = await session.scalar(select(func.min(VenueRank.refreshed_at)))
    return oldest is None or datetime.now(timezone.utc) - oldest > REFRESH_AFTER


async def refresh(session: AsyncSession, core_rows: list[list[str]], openalex_sources: list[dict]) -> int:
    """Replaces the lists and clears every reference's tier, so all re-rank against the new lists. A download where
    either list came back empty (CORE answering a login or block page, a changed format) or the whole set shrank
    below half of what is stored keeps the old lists. Returns the number of keys stored, 0 when kept."""
    global _cache
    # one refresh at a time; a job that downloaded alongside another finds the lists fresh and changes nothing
    await session.execute(text("SELECT pg_advisory_xact_lock(hashtext('venue_ranks_refresh'))"))
    if not await is_stale(session):
        return 0  # the lock goes with the caller's transaction
    core, journals = core_entries(core_rows), openalex_entries(openalex_sources)
    index = build_index([*core, *journals])
    stored = await session.scalar(select(func.count()).select_from(VenueRank)) or 0
    if not core or not journals or len(index.names) + len(index.acronyms) < stored * KEEP_SHARE:
        return 0
    rows = [
        {"kind": kind, "key": key, "tier": rank.tier, "label": rank.label}
        for kind, table in (("name", index.names), ("acronym", index.acronyms))
        for key, rank in table.items()
    ]
    await session.execute(delete(VenueRank))
    for start in range(0, len(rows), _INSERT_CHUNK):
        await session.execute(insert(VenueRank), rows[start : start + _INSERT_CHUNK])
    await session.execute(
        update(ExternalRef).where(ExternalRef.venue_tier.is_not(None)).values(venue_tier=None, venue_rank=None)
    )
    await session.commit()
    _cache = None
    return len(rows)


async def current_index(session: AsyncSession) -> VenueIndex:
    """The lists, read once per _CACHE_SECONDS per process."""
    global _cache
    if _cache and time.monotonic() - _cache[0] < _CACHE_SECONDS:
        return _cache[1]
    tables: dict[str, dict[str, Rank]] = {"name": {}, "acronym": {}}
    for kind, key, tier, label in await session.execute(
        select(VenueRank.kind, VenueRank.key, VenueRank.tier, VenueRank.label)
    ):
        tables[kind][key] = Rank(tier, label)
    _cache = (time.monotonic(), VenueIndex(tables["name"], tables["acronym"]))
    return _cache[1]


def forget_index() -> None:
    """For tests and after a refresh in another process: the next read goes to the table."""
    global _cache
    _cache = None


def ref_rank(index: VenueIndex, venue: str | None, published_venue: str | None, source_type: str | None) -> Rank:
    return rank_of(index, published_venue or venue, source_type)


async def rank_ref(session: AsyncSession, ref: ExternalRef) -> None:
    """Gives one reference its tier, once the lists are loaded (until then it waits for the hourly job)."""
    index = await current_index(session)
    if index.names:
        rank = ref_rank(index, ref.venue, ref.published_venue, ref.source_type)
        ref.venue_tier, ref.venue_rank = rank.tier, rank.label


async def rank_unranked(session: AsyncSession, limit: int = BATCH) -> int:
    """Ranks up to `limit` references that have no tier yet; 0 when none are left or the lists aren't loaded."""
    index = await current_index(session)
    if not index.names:
        return 0
    rows = (await session.execute(
        select(ExternalRef.id, ExternalRef.venue, ExternalRef.published_venue, ExternalRef.source_type)
        .where(ExternalRef.venue_tier.is_(None)).limit(limit)
    )).all()  # fmt: skip
    if rows:
        ranks = [(row.id, ref_rank(index, row.venue, row.published_venue, row.source_type)) for row in rows]
        await session.execute(
            update(ExternalRef), [{"id": i, "venue_tier": r.tier, "venue_rank": r.label} for i, r in ranks]
        )
        await session.commit()
    return len(rows)


def match_text(title: str | None, abstract: str | None, venue: str | None, published_venue: str | None) -> str:
    return " ".join(part for part in (title, abstract, venue, published_venue) if part)


def verdict(
    query: query_match.Query, title: str | None, abstract: str | None, venue: str | None, published_venue: str | None
) -> bool | None:
    """Whether a hit mentions every part of the query. Without an abstract a title can say yes, but never no: None,
    unknown, until an abstract arrives (most Crossref and ACM records have none)."""
    found = query_match.matches(query, match_text(title, abstract, venue, published_venue))
    return True if found else (False if (abstract or "").strip() else None)


def ref_verdict(query: query_match.Query, ref: ExternalRef) -> bool | None:
    return verdict(query, ref.title, ref.abstract, ref.venue, ref.published_venue)


async def check_unchecked_hits(session: AsyncSession, limit: int = BATCH) -> int:
    """Checks up to `limit` database-search hits against the query of the run that first found them: those never
    checked (found before M91), and those left unknown whose abstract has since arrived (a recheck always decides,
    so this ends). ponytail: a later run's query is not tried; the hit_links table has every run if that matters."""
    hit = WorkspaceSearchHit
    has_abstract = func.btrim(func.coalesce(ExternalRef.abstract, "")) != ""  # verdict()'s own rule, or this never ends
    rows = (await session.execute(
        select(hit.id, WorkspaceSearchRun.query_text, ExternalRef.id.label("ref_id"), ExternalRef.title,
               ExternalRef.abstract, ExternalRef.venue, ExternalRef.published_venue)
        .join(WorkspaceSearchRun, WorkspaceSearchRun.id == hit.run_id)
        .join(ExternalRef, ExternalRef.id == hit.external_ref_id, isouter=True)
        .where(hit.source_method == "database_search")
        .where(hit.query_checked_at.is_(None) | (hit.query_match.is_(None) & has_abstract))
        .limit(limit)
    )).all()  # fmt: skip
    if rows:
        queries: dict[str, query_match.Query] = {}
        now = datetime.now(timezone.utc)
        updates = []
        for row in rows:
            query = queries.setdefault(row.query_text, query_match.parse(row.query_text))
            decided = (
                True if row.ref_id is None else verdict(query, row.title, row.abstract, row.venue, row.published_venue)
            )
            updates.append({"id": row.id, "query_match": decided, "query_checked_at": now})
        await session.execute(update(WorkspaceSearchHit), updates)
        await session.commit()
    return len(rows)
