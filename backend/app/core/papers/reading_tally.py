"""How the reader checked the AI on one paper (M87, T11): counted from rows the paper already keeps, so nothing is
collected for it. Quiz outputs, mark decisions and draft lines all survive a deleted note or a re-run. Kept out of
MCP, exports, the handout and the workspace package: it is never sent anywhere."""

import uuid
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.notes.nuggets import OUTPUT_KIND as NUGGETS
from app.core.notes.open_problems import OUTPUT_KIND as OPEN_PROBLEMS
from app.core.notes.quiz import CHECK_OUTPUT_KIND, QUESTION_OUTPUT_KIND
from app.core.papers.links_draft import OUTPUT_KIND as LINKS
from app.core.papers.papers import get_paper

LINE_DRAFTS = [NUGGETS, LINKS, OPEN_PROBLEMS]  # the drafts the reader keeps or drops line by line

_TALLY = text(
    """
    SELECT
      (SELECT count(*) FROM llm_outputs WHERE paper_id = :paper AND kind = :question) AS questions,
      (SELECT count(*) FROM llm_outputs WHERE paper_id = :paper AND kind = :check
          AND jsonb_array_length(coalesce(check_result->'lines', '[]')) > 0) AS checked,  -- a check that kept no line
                                                                                         -- showed the reader nothing
      (SELECT count(*) FROM llm_outputs o WHERE o.paper_id = :paper AND o.kind = :check AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(coalesce(o.check_result->'lines', '[]')) l
           WHERE l->>'verdict' IN ('missed', 'wrong'))) AS checked_with_miss,
      m.marks, m.marks_kept, m.marks_recoloured, m.marks_dropped,
      (SELECT coalesce(sum(jsonb_array_length(coalesce(check_result->'lines', '[]'))), 0) FROM llm_outputs
        WHERE paper_id = :paper AND kind = ANY(:drafts)) AS lines_offered,
      (SELECT count(*) FROM llm_outputs o
         CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(o.check_result->'dropped_lines', '[]')) d(idx)
        WHERE o.paper_id = :paper AND o.kind = ANY(:drafts)
          -- a dropped line kept later (a stale tab: the keep wins) is not dropped, as its draft shows it: a nuggets
          -- or open-problems line kept as a note, a links line whose kept link still exists, typed, from this draft
          AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.source_id = o.id AND n.source_block = d.idx::int)
          AND NOT EXISTS (SELECT 1 FROM paper_links pl
                           WHERE pl.id::text = o.check_result->'kept'->>d.idx
                             AND pl.source_id = o.id AND pl.kind IS NOT NULL)
      ) AS lines_dropped
      FROM (SELECT count(*) AS marks,
                   count(*) FILTER (WHERE state = 'kept') AS marks_kept,
                   count(*) FILTER (WHERE recoloured AND state = 'kept') AS marks_recoloured,
                   count(*) FILTER (WHERE state = 'dropped') AS marks_dropped
              FROM paper_marks WHERE paper_id = :paper) m
    """
)


@dataclass(frozen=True)
class ReadingTally:
    questions: int  # quiz questions asked
    checked: int  # quiz answers checked with at least one line shown
    checked_with_miss: int  # of those, with a line the model marked missed or wrong
    marks: int  # highlights the AI suggested that the paper still holds (a re-run replaces only undecided ones)
    marks_kept: int
    marks_recoloured: int  # of the kept ones
    marks_dropped: int
    lines_offered: int  # nuggets, typed links and open problems lines offered, every run
    lines_dropped: int  # of those, dropped by the reader and not kept later


async def tally(session: AsyncSession, paper_id: uuid.UUID) -> ReadingTally:
    """Raises NotFound for an unknown paper."""
    await get_paper(session, paper_id)
    params = {"paper": paper_id, "question": QUESTION_OUTPUT_KIND, "check": CHECK_OUTPUT_KIND, "drafts": LINE_DRAFTS}
    row = (await session.execute(_TALLY, params)).one()
    return ReadingTally(**{name: int(value) for name, value in row._mapping.items()})
