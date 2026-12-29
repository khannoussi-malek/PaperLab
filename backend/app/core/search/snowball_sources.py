"""What one seed cites and what cites it, for a snowball hop: OpenAlex and Semantic Scholar, both asked at once and
merged. Neither has every list: on eight library papers (2026-12-29) Semantic Scholar had no references for three
that OpenAlex had, and up to 45% more for the others. Without an API key it also refuses requests at busy times."""

import asyncio
from dataclasses import dataclass

import httpx

from app.core.search import discovery
from app.core.search.from_indexes import from_s2, from_work
from app.core.search.source_clients import Providers
from app.domain.candidates import Candidate
from app.providers import openalex, semantic_scholar

# Own constants, deliberately not references.py's REFS_CAP/CITING_CAP — the two features stay decoupled even
# though the values happen to match today.
SNOWBALL_REFS_CAP = 500
SNOWBALL_CITING_CAP = 200
SOURCES = ("openalex", "semantic_scholar")  # most trusted first


@dataclass(frozen=True)
class SeedKeys:
    """What a seed can be looked up by."""

    doi: str | None
    title: str
    openalex_id: str | None = None


@dataclass(frozen=True)
class Answer:
    """`found`: per answered direction ("backward", "forward"), each source's candidates; `errors`: why a direction
    has no answer, keyed "<source>_<direction>"."""

    found: dict[str, dict[str, list[Candidate]]]
    errors: dict[str, str]


@dataclass(frozen=True)
class _One:
    """One source's own answer."""

    found: dict[str, list[Candidate]]
    errors: dict[str, str]


async def _each(source: str, asks: dict) -> _One | None:
    """Every direction asked on its own, so one failing or unknown never drops the other's results. None when the
    source doesn't know the paper either way."""
    found: dict[str, list[Candidate]] = {}
    errors: dict[str, str] = {}
    for direction, ask in asks.items():
        try:
            candidates = await ask()
        except httpx.HTTPError as exc:
            errors[f"{source}_{direction}"] = str(exc)
            continue
        if candidates is not None:
            found[direction] = candidates
    return _One(found, errors) if found or errors else None


async def _from_openalex(http: httpx.AsyncClient, seed: SeedKeys, directions: list[str]) -> _One | None:
    work_id = seed.openalex_id
    if work_id is None and seed.doi:
        work = await openalex.get_work(http, f"doi:{seed.doi.lower()}")
        work_id = work.get("id") if work else None
    if work_id is None:  # no DOI either: Semantic Scholar can match a title
        return None
    work_id = work_id.rsplit("/", 1)[-1]

    async def backward():
        ids = await openalex.referenced_works(http, work_id)
        return [from_work(w) for w in await openalex.works_by_ids(http, ids[:SNOWBALL_REFS_CAP])]

    async def forward():
        return [from_work(w) for w in await openalex.citing_works(http, work_id, SNOWBALL_CITING_CAP)]

    asks = {"backward": backward, "forward": forward}
    return await _each("openalex", {d: asks[d] for d in directions})


async def _from_s2(http: httpx.AsyncClient, seed: SeedKeys, directions: list[str]) -> _One | None:
    key = await discovery.s2_key(http, seed.doi, seed.title)
    if key is None:
        return None

    async def backward():
        papers = await semantic_scholar.references(http, key, SNOWBALL_REFS_CAP)
        return None if papers is None else [from_s2(p) for p in papers]

    async def forward():
        papers = await semantic_scholar.citations(http, key, SNOWBALL_CITING_CAP)
        return None if papers is None else [from_s2(p) for p in papers]

    asks = {"backward": backward, "forward": forward}
    return await _each("semantic_scholar", {d: asks[d] for d in directions})


_ASKS = {"openalex": _from_openalex, "semantic_scholar": _from_s2}


async def _ask_one(source: str, http: httpx.AsyncClient, seed: SeedKeys, directions: list[str]) -> _One | None:
    try:
        return await _ASKS[source](http, seed, directions)
    except httpx.HTTPError as exc:  # the lookup itself failed, before either direction was asked
        return _One({}, {f"{source}_{d}": str(exc) for d in directions})


def _answered(direction: str, by_source: dict[str, list[Candidate]], failed: bool) -> bool:
    """A paper nobody cites is an answer. A paper that cites nothing isn't one while another source failed: every
    paper cites something, so the source that answered just has no list."""
    return bool(by_source) and (direction == "forward" or not failed or any(by_source.values()))


async def ask(providers: Providers, seed: SeedKeys, directions: list[str]) -> Answer | None:
    """The seed's papers per direction from every source that is on; None when none of them knows the seed. A
    failure is reported only for a direction that has no answer without it."""
    clients = {source: http for source in SOURCES if (http := providers.client(source)) is not None}
    replies = await asyncio.gather(*(_ask_one(source, http, seed, directions) for source, http in clients.items()))
    known = {source: reply for source, reply in zip(clients, replies) if reply is not None}
    if not known:
        return None
    found: dict[str, dict[str, list[Candidate]]] = {}
    errors: dict[str, str] = {}
    for direction in directions:
        by_source = {source: one.found[direction] for source, one in known.items() if direction in one.found}
        failures = {k: v for one in known.values() for k, v in one.errors.items() if k.endswith(f"_{direction}")}
        if _answered(direction, by_source, bool(failures)):
            found[direction] = by_source
        else:
            errors |= failures
    return Answer(found, errors)
