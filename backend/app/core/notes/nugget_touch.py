"""Where the reader's nuggets touch what they read next (M83 §5, M84 §2): the rules both surfaces share, and the
First-pass list of nuggets from other papers that a paper comes close to."""

import uuid
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.notes.ai_notes import MCP_OUTPUT_KIND
from app.core.papers import papers

# Reader notes: the ones the reader wrote or kept. A note an agent wrote over MCP (provenance llm, from an mcp
# llm_outputs row) is the agent's, not the reader's, so it neither ranks nor touches anything. Reads alias `nt`.
READER_NOTE = f"""NOT (nt.provenance = 'llm' AND EXISTS (
               SELECT 1 FROM llm_outputs o WHERE o.id = nt.source_id AND o.kind = '{MCP_OUTPUT_KIND}'))"""

# Measured on live data embedded with nomic-embed-text (Ollama): at 0.6 a short reader note came close to 42% of
# unrelated papers and to 81% of the works citing its own paper; at 0.75, to 0.5% of unrelated papers, and the pairs
# above it read as genuinely related. The same floor fits chunks and titles.
# ponytail: measured on short reader notes, not real nuggets (live had none yet), and per embed model: another
# model's similarities sit on another scale, so a model switch needs the measurement redone.
NUGGET_TOUCH = 0.75
TOUCH_WORDS = 10
MAX_TOUCHES = 3


def first_words(body: str) -> str:
    """A nugget as a touch shows it: its first TOUCH_WORDS words, with "…" when there are more."""
    words = body.split()
    return " ".join(words[:TOUCH_WORDS]) + ("…" if len(words) > TOUCH_WORDS else "")


@dataclass(frozen=True)
class PaperTouch:
    note_id: uuid.UUID
    paper_id: uuid.UUID  # the nugget's paper, for the link to the note
    text: str  # its first words
    page: int  # this paper's page that comes closest


# Each reader nugget kept on another paper, against this paper's closest chunk under the same embed model.
# ponytail: a scan of the paper's chunks per nugget; fine for tens of nuggets and hundreds of chunks. Add a vector
# index when a library's nuggets reach the thousands.
_TOUCHES = text(
    f"""
    SELECT nt.id AS note_id, nt.body, best.similarity, best.page,
           (SELECT np.paper_id FROM note_papers np WHERE np.note_id = nt.id ORDER BY np.paper_id LIMIT 1) AS paper_id
      FROM notes nt
      JOIN note_embeddings n ON n.note_id = nt.id
      CROSS JOIN LATERAL (
        SELECT 1 - (c.embedding <=> n.embedding) AS similarity, c.page
          FROM chunks c
         WHERE c.paper_id = :paper_id AND c.embedding IS NOT NULL AND c.embed_model = n.embed_model
         ORDER BY c.embedding <=> n.embedding, c.ordinal
         LIMIT 1
      ) best
     WHERE nt.kind = 'nugget' AND {READER_NOTE}
       AND EXISTS (SELECT 1 FROM note_papers np WHERE np.note_id = nt.id)
       AND NOT EXISTS (SELECT 1 FROM note_papers own WHERE own.note_id = nt.id AND own.paper_id = :paper_id)
       AND best.similarity >= :touch
     ORDER BY best.similarity DESC, nt.id
     LIMIT :max
    """
)


async def nugget_touches(session: AsyncSession, paper_id: uuid.UUID) -> list[PaperTouch]:
    """Up to MAX_TOUCHES reader nuggets from other papers that this paper comes close to, closest first. Empty
    when the paper has no chunks, or the library no nuggets or no search model. Raises NotFound for an unknown paper."""
    await papers.get_paper(session, paper_id)
    rows = await session.execute(_TOUCHES, {"paper_id": paper_id, "touch": NUGGET_TOUCH, "max": MAX_TOUCHES})
    return [PaperTouch(row.note_id, row.paper_id, first_words(row.body), row.page) for row in rows]
