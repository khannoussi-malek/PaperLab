"""Listing references: one paper's, ranked and summarized, and the library-wide view with co-citations and coverage."""

import dataclasses
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.citations.references import (
    CO_CITATION_SUMMARY,
    COCITED_MIN,
    FETCH_FAILED,
    FETCH_STALE,
    Listing,
    NuggetTouch,
    ReferenceRow,
    Summary,
)
from app.core.notes.nugget_touch import NUGGET_TOUCH, READER_NOTE, first_words
from app.core.papers import papers
from app.core.workspaces import workspaces
from app.domain.source_types import PREPRINT_SERVERS
from app.models.note import NoteKind

# The one in-library match (D121, D165): the tab, the References page and the graph all compose this. A reference is a
# library paper when it was imported as one, or a paper has its OpenAlex ID, its DOI in any case, or its arXiv DOI.
# openalex_id/arxiv_id come from external_ids (Phase 0b), not the legacy columns of the same name — those stay
# mapped on the model but are no longer written by anything, so a reference discovered after this migration would
# never match here if this still joined on them directly.
IN_LIBRARY = """in_library(ref_id, paper_id) AS (
  SELECT id, imported_as FROM external_refs WHERE imported_as IS NOT NULL
  UNION SELECT r.id, p.id FROM external_refs r JOIN papers p ON p.openalex_id = r.external_ids->>'openalex'
         WHERE r.imported_as IS NULL
  UNION SELECT r.id, p.id FROM external_refs r JOIN papers p ON lower(p.doi) = lower(r.doi)
         WHERE r.imported_as IS NULL
  UNION SELECT r.id, p.id FROM external_refs r
           JOIN papers p ON lower(p.doi) = '10.48550/arxiv.' || lower(r.external_ids->>'arxiv')
         WHERE r.imported_as IS NULL
)"""

# The reference's closest reader note (same embed model): its similarity ranks the row (D80), and a nugget close
# enough touches it (NUGGET_TOUCH). Joined LATERAL as `closest`, so both statements share it.
# ponytail: no vector index; at library scale (hundreds of refs, tens of notes) a scan beats an HNSW build. Add one
# when a library passes ~50k references.
CLOSEST_NOTE = f"""LEFT JOIN LATERAL (
        SELECT nt.id AS note_id, nt.kind, nt.body, 1 - (r.title_embedding <=> n.embedding) AS similarity,
               (SELECT np.paper_id FROM note_papers np WHERE np.note_id = nt.id ORDER BY np.paper_id LIMIT 1)
                 AS paper_id
          FROM note_embeddings n JOIN notes nt ON nt.id = n.note_id
         WHERE r.title_embedding IS NOT NULL AND n.embed_model = r.title_embed_model AND {READER_NOTE}
         ORDER BY r.title_embedding <=> n.embedding, nt.id
         LIMIT 1
      ) closest ON true"""
CLOSEST_COLUMNS = """closest.similarity AS note_similarity, closest.kind AS touch_kind,
           closest.note_id AS touch_note_id, closest.paper_id AS touch_paper_id, closest.body AS touch_body"""

# Columns the statements select only to rank a row or build its touch; every other column is a ReferenceRow field.
_READ_ONLY = {"note_similarity", "citing", "touch_kind", "touch_note_id", "touch_paper_id", "touch_body"}

# D80's tiers, written once. Bare output-column names, so Postgres reads them as the SELECT's own columns in both
# statements (pr.position in the tab, l.position on the page).
RANK = "cocitation DESC, note_similarity DESC NULLS LAST, has_pdf DESC, cited_by_count DESC NULLS LAST, position"

_LISTING = text(
    f"""
    WITH {IN_LIBRARY}
    SELECT r.id, r.title, r.authors, r.year, r.venue, r.doi,
           r.external_ids->>'arxiv' AS arxiv_id, r.external_ids->>'openalex' AS openalex_id,
           r.external_ids->>'semantic_scholar' AS s2_id, r.cited_by_count,
           jsonb_array_length(r.pdf_urls) > 0 AS has_pdf,
           (SELECT count(DISTINCT other.paper_id) FROM paper_references other
             WHERE other.ref_id = r.id AND other.direction = pr.direction) AS cocitation,
           {CLOSEST_COLUMNS},
           (SELECT il.paper_id FROM in_library il WHERE il.ref_id = r.id ORDER BY il.paper_id LIMIT 1) AS paper_id,
           (SELECT p.file_path IS NOT NULL FROM in_library il JOIN papers p ON p.id = il.paper_id
             WHERE il.ref_id = r.id ORDER BY il.paper_id LIMIT 1) AS paper_has_pdf,
           pr.position, r.queued_at
      FROM paper_references pr
      JOIN external_refs r ON r.id = pr.ref_id
      {CLOSEST_NOTE}
     WHERE pr.paper_id = :paper_id AND pr.direction = :direction
     ORDER BY {RANK}
    """
)


def _touch(fields: Mapping) -> NuggetTouch | None:
    """A nugget closest to the reference, close enough, on a paper the link can open; else None."""
    if (
        fields["touch_kind"] != NoteKind.NUGGET
        or fields["note_similarity"] < NUGGET_TOUCH
        or not fields["touch_paper_id"]
    ):
        return None
    return NuggetTouch(
        note_id=fields["touch_note_id"], paper_id=fields["touch_paper_id"], text=first_words(fields["touch_body"])
    )


def _row(fields: Mapping) -> ReferenceRow:
    """A ReferenceRow from either statement's columns: the ranking and touch columns are read, not kept."""
    return ReferenceRow(
        **{key: value for key, value in fields.items() if key not in _READ_ONLY}, touches=_touch(fields)
    )


def shown_state(state: str, error: str | None, requested_at: datetime | None) -> tuple[str, str | None]:
    """The 10-minute stale rule (a lost job, e.g. a worker restart mid-fetch): shown as failed, so Try again claims
    it as request_fetch does. Shared by the tab's listing and the References page's coverage."""
    if state == "fetching" and (requested_at is None or requested_at < datetime.now(timezone.utc) - FETCH_STALE):
        return "failed", FETCH_FAILED
    return state, error


async def listing(session: AsyncSession, paper_id: uuid.UUID, direction: str) -> Listing:
    paper = await papers.get_paper(session, paper_id)
    rows = [
        _row(row._mapping) for row in await session.execute(_LISTING, {"paper_id": paper_id, "direction": direction})
    ]
    state, error = shown_state(paper.references_state, paper.references_error, paper.references_requested_at)
    return Listing(
        state=state,
        error=error,
        direction=direction,
        summary=summarize(rows),
        rows=rows,
    )


def summarize(rows: Sequence[ReferenceRow]) -> Summary:
    return Summary(
        cited_by_3plus=sum(row.cocitation >= CO_CITATION_SUMMARY for row in rows),
        with_pdf=sum(row.has_pdf for row in rows),
    )


@dataclass(frozen=True)
class UnfetchedPaper:
    id: uuid.UUID
    title: str
    state: str  # none | fetching | failed (shown state)
    error: str | None


@dataclass(frozen=True)
class Coverage:
    fetched: int
    total: int
    unfetched: list[UnfetchedPaper]  # by title, then id


@dataclass(frozen=True)
class ReferencePage:
    coverage: Coverage
    to_read: list[ReferenceRow]  # newest queued_at first
    cited_by_several: list[ReferenceRow]  # D80 order
    citing_several: list[ReferenceRow]  # newest first (D177); cocitation = scope papers it cites
    outside: list["OutsidePick"]  # up to 3 works from below the cut (M84): far from the notes, or at random
    key_authors: list["KeyAuthor"]  # M86: who the scope's bibliographies keep citing, by Semantic Scholar id
    key_venues: list["KeyVenue"]  # M86: where those cited works appeared, preprint servers left out


# The page's pool: the references linked to a paper in scope (the library, or one workspace), with how many cite
# them, are cited by them, and their earliest position. The page and its outside picks both read it.
_SCOPE_PAPERS = """scope(paper_id) AS (
      SELECT p.id FROM papers p
       WHERE CAST(:workspace AS uuid) IS NULL
          OR EXISTS (SELECT 1 FROM workspace_papers wp WHERE wp.paper_id = p.id AND wp.workspace_id = :workspace)
    )"""
_SCOPE = f"""{IN_LIBRARY}, {_SCOPE_PAPERS}, linked(ref_id, cocitation, citing, position) AS (
      SELECT pr.ref_id,
             count(DISTINCT pr.paper_id) FILTER (WHERE pr.direction = 'cites'),
             count(DISTINCT pr.paper_id) FILTER (WHERE pr.direction = 'cited_by'),
             min(pr.position)
        FROM paper_references pr JOIN scope s ON s.paper_id = pr.paper_id
       GROUP BY pr.ref_id
    )"""
_PAGE_COLUMNS = f"""r.id, r.title, r.authors, r.year, r.venue, r.doi,
           r.external_ids->>'arxiv' AS arxiv_id, r.external_ids->>'openalex' AS openalex_id,
           r.external_ids->>'semantic_scholar' AS s2_id, r.cited_by_count,
           jsonb_array_length(r.pdf_urls) > 0 AS has_pdf, coalesce(l.cocitation, 0) AS cocitation,
           coalesce(l.citing, 0) AS citing, {CLOSEST_COLUMNS},
           NULL::uuid AS paper_id, NULL::boolean AS paper_has_pdf, coalesce(l.position, 0) AS position, r.queued_at"""

_PAGE = text(
    f"""
    WITH {_SCOPE}
    SELECT {_PAGE_COLUMNS}
      FROM external_refs r LEFT JOIN linked l ON l.ref_id = r.id
      {CLOSEST_NOTE}
     WHERE NOT EXISTS (SELECT 1 FROM in_library il WHERE il.ref_id = r.id)
       AND (l.ref_id IS NOT NULL OR (r.queued_at IS NOT NULL AND CAST(:workspace AS uuid) IS NULL))
       AND (r.queued_at IS NOT NULL OR l.cocitation >= :cocited_min OR l.citing >= :cocited_min)
     ORDER BY {RANK}, r.id
    """
)

# --- outside your notes (M84 §1, T9) -----------------------------------------------------------------------------
# The page cuts at COCITED_MIN, and its order follows the reader's notes: an echo chamber. A few works from below
# the cut come back, labelled: well cited but far from the notes, and one at random.

WELL_CITED = 20  # the most-cited works below the cut, from which the far ones are taken
FAR_PICKS = 2
# Below the cut: linked to a scope paper, not in the library, not To read, cited by and citing fewer than COCITED_MIN.
_BELOW_CUT = """NOT EXISTS (SELECT 1 FROM in_library il WHERE il.ref_id = r.id) AND r.queued_at IS NULL
       AND l.cocitation < :cocited_min AND l.citing < :cocited_min"""

# Far is a rank, not a threshold: of the WELL_CITED most-cited, the least close to any reader note. A work with no
# vector (no search model) counts as farthest, so with none at all this is simply the most cited.
_OUTSIDE_FAR = text(
    f"""
    WITH {_SCOPE}, well(ref_id) AS (
      SELECT r.id FROM external_refs r JOIN linked l ON l.ref_id = r.id
       WHERE {_BELOW_CUT} AND r.cited_by_count IS NOT NULL
       ORDER BY r.cited_by_count DESC, r.id
       LIMIT :well_cited
    )
    SELECT {_PAGE_COLUMNS}
      FROM external_refs r JOIN well w ON w.ref_id = r.id JOIN linked l ON l.ref_id = r.id
      {CLOSEST_NOTE}
     ORDER BY note_similarity ASC NULLS FIRST, r.cited_by_count DESC, r.id
     LIMIT :far
    """
)

# One more work from below the cut, by a seeded hash: the same pick all day, a new one the next. The id is picked
# first, so the closest-note lookup runs for that one row, not for every work below the cut.
_OUTSIDE_RANDOM = text(
    f"""
    WITH {_SCOPE}, pick(ref_id) AS (
      SELECT r.id FROM external_refs r JOIN linked l ON l.ref_id = r.id
       WHERE {_BELOW_CUT} AND NOT (r.id = ANY(CAST(:picked AS uuid[])))
       ORDER BY md5(r.id::text || :seed), r.id
       LIMIT 1
    )
    SELECT {_PAGE_COLUMNS}
      FROM external_refs r JOIN pick p ON p.ref_id = r.id JOIN linked l ON l.ref_id = r.id
      {CLOSEST_NOTE}
    """
)


@dataclass(frozen=True)
class OutsidePick:
    reference: ReferenceRow
    why: str  # far | random


def outside_seed(workspace_id: uuid.UUID | None) -> str:
    """Today's seed for the random pick, per scope: stable through the day, new the next."""
    return f"{datetime.now(timezone.utc).date()}:{workspace_id or 'library'}"


async def _outside(session: AsyncSession, workspace_id: uuid.UUID | None, seed: str) -> list[OutsidePick]:
    params = {"workspace": workspace_id, "cocited_min": COCITED_MIN}
    far_rows = await session.execute(_OUTSIDE_FAR, {**params, "well_cited": WELL_CITED, "far": FAR_PICKS})
    picks = [OutsidePick(_row(row._mapping), "far") for row in far_rows]
    picked = [pick.reference.id for pick in picks]
    random_row = (await session.execute(_OUTSIDE_RANDOM, {**params, "picked": picked, "seed": seed})).first()
    return picks + ([OutsidePick(_row(random_row._mapping), "random")] if random_row else [])


# --- key authors and venues (M86) ---------------------------------------------------------------------------------
# Read from the scope papers' bibliographies ('cites' edges). Each needs KEY_MIN scope papers; an author also needs
# KEY_MIN distinct works, so one big-team paper's co-author block doesn't fill the list.
KEY_MIN = 2
KEY_LIMIT = 8
# ponytail: venue spellings still differ by source ("NeurIPS" vs "Neural Information Processing Systems"); add an
# alias table if that splits a top venue.
_CITED = """paper_references pr JOIN scope s ON s.paper_id = pr.paper_id JOIN external_refs r ON r.id = pr.ref_id"""
_KEY_AUTHORS = text(
    f"""
    WITH {_SCOPE_PAPERS}
    SELECT a->>'id' AS id, mode() WITHIN GROUP (ORDER BY a->>'name') AS name,
           count(DISTINCT pr.paper_id) AS papers, count(DISTINCT pr.ref_id) AS works
      FROM {_CITED} CROSS JOIN LATERAL jsonb_array_elements(r.s2_authors) a
     WHERE pr.direction = 'cites'
     GROUP BY a->>'id'
    HAVING count(DISTINCT pr.paper_id) >= :min AND count(DISTINCT pr.ref_id) >= :min
     ORDER BY papers DESC, works DESC, name, id
     LIMIT :limit
    """
)
_KEY_VENUES = text(
    f"""
    WITH {_SCOPE_PAPERS}
    SELECT v.name, count(DISTINCT pr.paper_id) AS papers, count(DISTINCT pr.ref_id) AS works
      FROM {_CITED} CROSS JOIN LATERAL (
           SELECT coalesce(nullif(r.published_venue, ''), nullif(r.venue, '')) AS name) v
     WHERE pr.direction = 'cites' AND v.name IS NOT NULL AND v.name !~* :preprints
     GROUP BY v.name
    HAVING count(DISTINCT pr.paper_id) >= :min
     ORDER BY papers DESC, works DESC, v.name
     LIMIT :limit
    """
)


@dataclass(frozen=True)
class KeyAuthor:
    id: str  # Semantic Scholar author id
    name: str  # the spelling the bibliographies use most
    papers: int  # scope papers citing them
    works: int  # their distinct cited works


@dataclass(frozen=True)
class KeyVenue:
    name: str
    papers: int
    works: int


async def _keys(session: AsyncSession, workspace_id: uuid.UUID | None) -> tuple[list[KeyAuthor], list[KeyVenue]]:
    params = {"workspace": workspace_id, "min": KEY_MIN, "limit": KEY_LIMIT}
    found = await session.execute(_KEY_AUTHORS, params)
    authors = [KeyAuthor(**row._mapping) for row in found]
    found = await session.execute(_KEY_VENUES, {**params, "preprints": PREPRINT_SERVERS.pattern})
    return authors, [KeyVenue(**row._mapping) for row in found]


async def _coverage(session: AsyncSession, workspace_id: uuid.UUID | None) -> Coverage:
    """The papers in scope whose references are fetched, and the rest with the state they are in."""
    coverage_rows = list(
        await session.execute(
            text(
                """
                SELECT p.id, p.title, p.references_state, p.references_error, p.references_requested_at,
                       p.references_state = 'ready' OR EXISTS (
                           SELECT 1 FROM paper_references pr WHERE pr.paper_id = p.id
                       ) AS fetched
                  FROM papers p
                 WHERE CAST(:workspace AS uuid) IS NULL
                    OR EXISTS (
                        SELECT 1 FROM workspace_papers wp WHERE wp.paper_id = p.id AND wp.workspace_id = :workspace
                    )
                """
            ),
            {"workspace": workspace_id},
        )
    )
    unfetched = sorted(
        (row for row in coverage_rows if not row.fetched),
        key=lambda row: (row.title, row.id),
    )
    return Coverage(
        fetched=sum(1 for row in coverage_rows if row.fetched),
        total=len(coverage_rows),
        unfetched=[
            UnfetchedPaper(
                row.id, row.title, *shown_state(row.references_state, row.references_error, row.references_requested_at)
            )
            for row in unfetched
        ],
    )


async def library_listing(
    session: AsyncSession, workspace_id: uuid.UUID | None = None, seed: str | None = None
) -> ReferencePage:
    """The References page (D121, D166): To read, works several scope papers cite, recent works that cite several of
    them (D177), a few from below the cut (M84) and the key authors and venues (M86), across the library or one
    workspace. `seed` fixes the random pick (default: today's). Raises NotFound for an unknown workspace."""
    if workspace_id is not None:
        await workspaces.get(session, workspace_id)
    raw = list(await session.execute(_PAGE, {"workspace": workspace_id, "cocited_min": COCITED_MIN}))
    rows = [_row(row._mapping) for row in raw]
    citing_by_id = {row.id: row.citing for row in raw}
    to_read = sorted((r for r in rows if r.queued_at is not None), key=lambda r: (-r.queued_at.timestamp(), r.id))
    cited_by_several = [r for r in rows if r.cocitation >= COCITED_MIN]
    citing_several = sorted(
        (dataclasses.replace(r, cocitation=citing_by_id[r.id]) for r in rows if citing_by_id[r.id] >= COCITED_MIN),
        key=lambda r: (-(r.year or -1), -r.cocitation, r.id),
    )
    coverage = await _coverage(session, workspace_id)
    outside = await _outside(session, workspace_id, seed or outside_seed(workspace_id))
    key_authors, key_venues = await _keys(session, workspace_id)
    return ReferencePage(
        coverage=coverage,
        to_read=to_read,
        cited_by_several=cited_by_several,
        citing_several=citing_several,
        outside=outside,
        key_authors=key_authors,
        key_venues=key_venues,
    )
