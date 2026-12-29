"""What one seed cites and what cites it, for a snowball hop: OpenAlex first, Semantic Scholar for what it couldn't
answer. Semantic Scholar alone was the source until 2026-12-29; without an API key it refuses most requests, so most
hops found nothing."""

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
SOURCES = ("openalex", "semantic_scholar")  # the order asked


@dataclass(frozen=True)
class SeedKeys:
    """What a seed can be looked up by."""

    doi: str | None
    title: str
    openalex_id: str | None = None


@dataclass(frozen=True)
class Answer:
    """`found`: candidates per answered direction ("backward", "forward"); `errors`: why the others failed, keyed
    "<source>_<direction>"."""

    found: dict[str, list[Candidate]]
    errors: dict[str, str]


async def _each(source: str, asks: dict) -> Answer | None:
    """Every direction asked on its own, so one failing never drops the other's results. None when the source answers
    that it doesn't know the paper."""
    found: dict[str, list[Candidate]] = {}
    errors: dict[str, str] = {}
    for direction, ask in asks.items():
        try:
            candidates = await ask()
        except httpx.HTTPError as exc:
            errors[f"{source}_{direction}"] = str(exc)
            continue
        if candidates is None:
            return None
        found[direction] = candidates
    return Answer(found, errors)


async def _from_openalex(http: httpx.AsyncClient, seed: SeedKeys, directions: list[str]) -> Answer | None:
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


async def _from_s2(http: httpx.AsyncClient, seed: SeedKeys, directions: list[str]) -> Answer | None:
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


def _unanswered(directions: list[str], found: dict[str, list[Candidate]]) -> list[str]:
    """The directions the next source is asked for. A paper always cites something, so an empty reference list means
    the source has none on file; a paper nobody cites is an answer."""
    return [d for d in directions if d not in found or (d == "backward" and not found[d])]


async def ask(providers: Providers, seed: SeedKeys, directions: list[str]) -> Answer | None:
    """The seed's papers per direction, from the first source that has them; None when no source knows the seed. A
    failure is reported only for a direction no source answered."""
    found: dict[str, list[Candidate]] = {}
    errors: dict[str, str] = {}
    known = False
    for source in SOURCES:
        http, left = providers.client(source), _unanswered(directions, found)
        if http is None or not left:
            continue
        try:
            answer = await _ASKS[source](http, seed, left)
        except httpx.HTTPError as exc:  # the lookup itself failed, before either direction was asked
            answer = Answer({}, {f"{source}_{d}": str(exc) for d in left})
        if answer is not None:
            known = True
            found |= {d: c for d, c in answer.found.items() if c or d not in found}
            errors |= answer.errors
    if not known:
        return None
    open_ = _unanswered(directions, found)
    missed = {key: why for key, why in errors.items() if key.rsplit("_", 1)[1] in open_}
    failed = {key.rsplit("_", 1)[1] for key in missed}
    return Answer({d: c for d, c in found.items() if d not in failed}, missed)
