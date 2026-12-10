"""Someone may have worked on this (M88): the later works citing a paper whose titles come close to the reader's open
problems on it. Close, not confirmed: the reader reads them to see."""

import uuid
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.notes.nugget_touch import NUGGET_TOUCH, READER_NOTE, first_words
from app.core.papers import papers

LATER_WORKS = 2  # per open problem, closest first
MAX_PROBLEMS = 5  # by their closest work

# Each reader open problem on this paper, against this paper's citing works under the same embed model (NUGGET_TOUCH,
# the one uncalibrated closeness knob). ponytail: a scan of the paper's citing works per problem; fine for the few
# hundred a fetch stores.
_LATER = text(
    f"""
    SELECT nt.id AS note_id, nt.body, w.id, w.title, w.year, w.doi, w.external_ids, w.similarity
      FROM notes nt
      JOIN note_embeddings n ON n.note_id = nt.id
      CROSS JOIN LATERAL (
        SELECT r.id, r.title, r.year, r.doi, r.external_ids, 1 - (r.title_embedding <=> n.embedding) AS similarity
          FROM paper_references pr JOIN external_refs r ON r.id = pr.ref_id
         WHERE pr.paper_id = :paper_id AND pr.direction = 'cited_by'
           AND r.title_embedding IS NOT NULL AND r.title_embed_model = n.embed_model
           AND 1 - (r.title_embedding <=> n.embedding) >= :touch
         ORDER BY r.title_embedding <=> n.embedding, r.id
         LIMIT :per_problem
      ) w
     WHERE nt.kind = 'future_work' AND {READER_NOTE}
       AND EXISTS (SELECT 1 FROM note_papers np WHERE np.note_id = nt.id AND np.paper_id = :paper_id)
     ORDER BY nt.id, w.similarity DESC, w.id
    """
)


@dataclass(frozen=True)
class LaterWorkRef:
    id: uuid.UUID
    title: str
    year: int | None
    doi: str | None
    external_ids: dict[str, str]


@dataclass(frozen=True)
class LaterWork:
    note_id: uuid.UUID
    text: str  # the open problem's first words
    works: list[LaterWorkRef]  # closest first


async def later_work(session: AsyncSession, paper_id: uuid.UUID) -> list[LaterWork]:
    """Up to MAX_PROBLEMS of the reader's open problems on this paper, each with up to LATER_WORKS citing works that
    come close, problems ordered by their closest work. Raises NotFound for an unknown paper."""
    await papers.get_paper(session, paper_id)
    params = {"paper_id": paper_id, "touch": NUGGET_TOUCH, "per_problem": LATER_WORKS}
    found: dict[uuid.UUID, tuple[float, LaterWork]] = {}
    for row in await session.execute(_LATER, params):
        ref = LaterWorkRef(row.id, row.title, row.year, row.doi, dict(row.external_ids))
        best, item = found.get(row.note_id, (row.similarity, LaterWork(row.note_id, first_words(row.body), [])))
        found[row.note_id] = (best, LaterWork(item.note_id, item.text, [*item.works, ref]))
    ranked = sorted(found.values(), key=lambda pair: (-pair[0], pair[1].note_id))
    return [item for _, item in ranked[:MAX_PROBLEMS]]
