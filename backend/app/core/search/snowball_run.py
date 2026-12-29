"""Snowballing from seed papers: their references and citing works, stored as hits."""

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.search import hit_links, snowball_sources
from app.core.search.batch_fetch import HitOrigin, _store_candidates_as_hits
from app.core.search.source_clients import Providers
from app.core.workspaces import workspaces
from app.domain.candidates import Candidate
from app.domain.errors import Conflict, NotFound
from app.models import Paper, workspace_papers
from app.models.references import ExternalRef
from app.models.workspace_search import WorkspaceSearchHit, WorkspaceSearchRun


@dataclass(frozen=True)
class Directions:
    """Which way a hop goes from each seed: backward to what it cites, forward to what cites it."""

    backward: bool
    forward: bool

    def kinds(self) -> list[str]:
        """The link kinds asked for, cites first."""
        return [kind for flag, kind in ((self.backward, "cites"), (self.forward, "cited_by")) if flag]


@dataclass(frozen=True)
class SnowballResult:
    new_hits: int
    skipped_seeds: list[uuid.UUID] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


NOT_FOUND = "not found in OpenAlex or Semantic Scholar"


def _found_counts(found: dict[str, list[Candidate]]) -> dict[str, int]:
    return {_DIRECTION_KINDS[direction][1]: len(candidates) for direction, candidates in found.items()}


def _joined(direction_errors: dict[str, str]) -> str | None:
    return "; ".join(direction_errors.values()) or None


_DIRECTION_KINDS = {"backward": ("snowball_backward", "cites"), "forward": ("snowball_forward", "cited_by")}


@dataclass(frozen=True)
class _Seed:
    """One seed of a hop: an imported library paper or a not-yet-imported workspace hit."""

    id: uuid.UUID
    kind: str  # "paper" | "hit"
    title: str  # shown in the run's stats
    doi: str | None  # what the sources are asked about, with lookup_title and openalex_id
    lookup_title: str | None  # None: a hit without an ExternalRef, nothing to look up
    hit_id: uuid.UUID | None  # the seed's hit, parent of the new hits (None for a hand-added paper that has none)
    paper_id: uuid.UUID | None  # the library paper (None for a hit seed)
    openalex_id: str | None = None


def _seed_entry(
    seed: _Seed, found: dict[str, int] | None = None, new: dict[str, int] | None = None, skipped: str | None = None,
    error: str | None = None, errors: dict[str, str] | None = None,
) -> dict:
    """One seed's line in stats_json["snowball"]["seeds"]; counts are keyed by link kind (cites / cited_by).
    `errors` is keyed by link kind too; `done` lists the kinds that came back without error; `hit_id` is the
    seed's hit (None for a hand-added paper that has none)."""
    zero = {"cites": 0, "cited_by": 0}
    by_kind = {**{k: None for k in zero}, **(errors or {})}
    return {
        "id": str(seed.id), "kind": seed.kind, "title": seed.title, "found": {**zero, **(found or {})},
        "new": {**zero, **(new or {})}, "skipped": skipped, "error": error,
        "errors": by_kind, "done": [k for k in (found or {}) if by_kind[k] is None],
        "hit_id": str(seed.hit_id) if seed.hit_id else None,
    }


def _kind_errors(direction_errors: dict[str, str]) -> dict[str, str]:
    """`direction_errors` is keyed "<source>_<direction>" (snowball_sources.Answer)."""
    by_kind: dict[str, str] = {}
    for key, message in direction_errors.items():
        kind = _DIRECTION_KINDS[key.rsplit("_", 1)[1]][1]
        by_kind[kind] = f"{by_kind[kind]}; {message}" if kind in by_kind else message
    return by_kind


async def _store_hop(
    session: AsyncSession, run: WorkspaceSearchRun, found: dict[str, list[Candidate]], seed: _Seed
) -> dict[str, int]:
    """Stores one seed's per-direction candidates as hits, each linked to the seed (its hit, or else the bare paper),
    one level below it. Returns the number of newly added hits per link kind."""
    level = await hit_links.level_of(session, seed.hit_id) if seed.hit_id else 0
    # ponytail: no seed_hit_id column on WorkspaceSearchHit — seed_paper_id stays unset for a hit-seeded
    # hop; the parent is recorded in workspace_hit_links instead.
    new: dict[str, int] = {}
    for direction, candidates in found.items():
        source_method, kind = _DIRECTION_KINDS[direction]
        origin = HitOrigin(
            source_method, kind, seed_paper_id=seed.paper_id, snowball_round=level + 1, parent_hit_id=seed.hit_id,
            parent_paper_id=None if seed.hit_id else seed.paper_id,
        )
        stored = await _store_candidates_as_hits(session, run, {"snowball": candidates}, origin)
        new[kind] = stored.new_hits
    return new


def _snowball_query_text(first_title: str | None, seed_count: int) -> str:
    more = f" and {seed_count - 1} more" if seed_count > 1 else ""
    return f'Snowball from "{first_title or "?"}"{more}'


async def _paper_seed(session: AsyncSession, workspace_id: uuid.UUID, paper_id: uuid.UUID) -> _Seed:
    member = (
        await session.execute(
            select(workspace_papers.c.paper_id).where(
                workspace_papers.c.workspace_id == workspace_id, workspace_papers.c.paper_id == paper_id
            )
        )
    ).first()
    if member is None:
        raise NotFound(f"paper {paper_id} not in workspace {workspace_id}")
    paper = await session.get(Paper, paper_id)
    parent_hit_id = await hit_links.seed_parent(session, workspace_id, paper_id)
    return _Seed(paper_id, "paper", paper.title, paper.doi, paper.title, parent_hit_id, paper_id, paper.openalex_id)


async def _hit_seed(session: AsyncSession, workspace_id: uuid.UUID, hit_id: uuid.UUID) -> _Seed:
    hit = await session.get(WorkspaceSearchHit, hit_id)
    if hit is None or hit.workspace_id != workspace_id:
        raise NotFound(f"hit {hit_id} not found in workspace {workspace_id}")
    ref = await session.get(ExternalRef, hit.external_ref_id) if hit.external_ref_id else None
    if ref is None:
        return _Seed(hit_id, "hit", hit.normalized_title, None, None, hit_id, None)
    return _Seed(hit_id, "hit", ref.title, ref.doi, ref.title, hit_id, None, (ref.external_ids or {}).get("openalex"))


async def _seeds(
    session: AsyncSession, workspace_id: uuid.UUID, paper_ids: list[uuid.UUID], hit_ids: list[uuid.UUID]
):
    """Papers first, then hits, each looked up only when its turn comes."""
    for paper_id in paper_ids:
        yield await _paper_seed(session, workspace_id, paper_id)
    for hit_id in hit_ids:
        yield await _hit_seed(session, workspace_id, hit_id)


async def _hop(
    session: AsyncSession, providers: Providers, run: WorkspaceSearchRun, seed: _Seed, directions: Directions
) -> tuple[dict, int, dict[str, str]]:
    """One seed's hop: its stats entry, the number of new hits, and the errors to report for the run."""
    if seed.lookup_title is None:
        return _seed_entry(seed, skipped=NOT_FOUND), 0, {}
    wanted = [d for d in _DIRECTION_KINDS if getattr(directions, d)]
    keys = snowball_sources.SeedKeys(seed.doi, seed.lookup_title, seed.openalex_id)
    answer = await snowball_sources.ask(providers, keys, wanted)
    if answer is None:
        return _seed_entry(seed, skipped=NOT_FOUND), 0, {}
    found, direction_errors = answer.found, answer.errors
    new = await _store_hop(session, run, found, seed)
    entry = _seed_entry(
        seed, _found_counts(found), new, error=_joined(direction_errors), errors=_kind_errors(direction_errors)
    )
    return entry, sum(new.values()), direction_errors


async def snowball(
    session: AsyncSession, providers: Providers, workspace_id: uuid.UUID, seed_paper_ids: list[uuid.UUID],
    seed_hit_ids: list[uuid.UUID], directions: Directions,
) -> SnowballResult:
    """One hop, from each seed, via OpenAlex, then Semantic Scholar (snowball_sources). A seed can be an
    already-imported library paper
    (seed_paper_ids) or a not-yet-imported workspace hit (seed_hit_ids) — citation-graph discovery only ever
    needs a doi/title, which a hit's own ExternalRef already has, so snowballing from it
    never requires a free PDF to have been found first (that's import_hits' separate concern: acquiring a copy
    of the paper, not discovering what it cites/is cited by). New hits land in the same pool as database-search
    hits (spec P8, §9), tagged snowball_backward/snowball_forward, deduped by (workspace_id, external_ref_id)
    through the same `_store_candidates_as_hits` path search_batch uses — a seed's reference already in the pool
    keeps its existing screening state.

    WorkspaceSearchHit.run_id is NOT NULL, and a snowball hop isn't a polling "run" — a lightweight run row is
    created once per call (status="exhausted" immediately: there's nothing to page) and used as every resulting
    hit's run_id, which also gives PRISMA's later per-run reporting a real row to point at.

    Both sources off raises Conflict once, up front, mirroring references.fetch()'s "nothing enabled" check: every
    seed would just land in skipped_seeds for the same reason."""
    await workspaces.require_writable(session, workspace_id)
    sources = [source for source in snowball_sources.SOURCES if providers.client(source) is not None]
    if not sources:
        raise Conflict("OpenAlex and Semantic Scholar are off. Turn one on in Settings → Paper sources to snowball.")

    run = WorkspaceSearchRun(
        workspace_id=workspace_id,
        query_text=_snowball_query_text(None, len(seed_paper_ids) + len(seed_hit_ids)),
        filters_json={}, query_overrides_json={}, sources_json=sources, status="exhausted",
        started_at=datetime.now(timezone.utc), stats_json={},
    )
    session.add(run)
    await session.flush()

    entries: list[dict] = []
    skipped: list[uuid.UUID] = []
    errors: dict[str, str] = {}
    new_hits = 0
    async for seed in _seeds(session, workspace_id, seed_paper_ids, seed_hit_ids):
        entry, added, seed_errors = await _hop(session, providers, run, seed, directions)
        entries.append(entry)
        skipped += [seed.id] if entry["skipped"] else []
        errors.update(seed_errors)
        new_hits += added

    if entries:
        run.query_text = _snowball_query_text(entries[0]["title"], len(entries))
    run.stats_json = {"snowball": {"seeds": entries, "directions": directions.kinds()}}
    await session.commit()
    return SnowballResult(new_hits=new_hits, skipped_seeds=skipped, errors=errors)
