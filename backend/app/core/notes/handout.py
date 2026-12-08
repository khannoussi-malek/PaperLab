"""The one-page handout (M83 §4): a paper's summary, nuggets, typed links and open problems as markdown, each item with
its page and a paperlab:// link. No model call: it holds only what the reader wrote or kept."""

import re
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.citations.csl_items import bibtex_keys, csl_item
from app.core.notes.notes_markdown import neutralise, paperlab_link
from app.core.papers.links_draft import TypedLinkView, typed_links
from app.core.papers.papers import get_paper
from app.domain.errors import Conflict
from app.models import Note, NoteKind, Provenance, note_anchors, note_papers

MAX_NUGGETS = 8
MAX_LINKS = 5
MAX_PROBLEMS = 5
KIND_WORD = {"agrees": "Agrees", "extends": "Extends", "contradicts": "Contradicts"}
READER_SUMMARY = (Provenance.HUMAN, Provenance.LLM_EDITED)  # an untouched AI summary is not the reader's


@dataclass(frozen=True)
class HandoutNote:
    body: str
    page: int | None  # its first anchor on this paper
    chunk_id: uuid.UUID | None


@dataclass(frozen=True)
class Handout:
    filename: str
    markdown: str


def _where(paper_id: uuid.UUID, note: HandoutNote) -> str:
    if note.page is None:
        return ""
    return f" (p. {note.page}, [open]({paperlab_link(paper_id, note.page, note.chunk_id)}))"


_BLOCK_START = re.compile(
    r"^(#|```|~~~|[-=]+$)"
)  # a heading, a code fence, or a line that makes the one above a heading


def _lines(text: str) -> list[str]:
    """The text's non-blank lines, escaped where they would start a heading or a code block: a reader's text must not
    swallow or split the handout's sections."""
    lines = (raw.strip() for raw in text.splitlines())
    return [("\\" + line if _BLOCK_START.match(line) else line) for line in lines if line]


def _paragraphs(text: str) -> list[str]:
    """The summary's paragraphs, kept as the reader wrote them, each line escaped as `_lines` does."""
    return ["\n".join(_lines(block)) for block in text.strip().split("\n\n") if block.strip()]


def _capped(items: list[str], total: int) -> list[str]:
    return items + ([f"- and {total - len(items)} more in PaperLab"] if total > len(items) else [])


def _item(paper_id: uuid.UUID, note: HandoutNote) -> str:
    first, *rest = _lines(note.body) or [""]
    return "\n".join([f"- {first}{_where(paper_id, note)}", *(f"  {line}" for line in rest)])


def _link(link: TypedLinkView) -> str:
    title = neutralise(link.other_title)
    lines = [f"- **{KIND_WORD[link.kind]}** · *{title}*: {neutralise(link.label)}"]
    lines += [f'  > This paper: "{neutralise(link.this_quote)}"'] if link.this_quote else []
    lines += [f'  > {title}: "{neutralise(link.other_quote)}"'] if link.other_quote else []
    return "\n".join([*lines, f"  [open the other paper](paperlab://papers/{link.other_id})"])


def render_handout(
    paper, summary: HandoutNote | None, nuggets: list[HandoutNote], links: list[TypedLinkView],
    problems: list[HandoutNote],
) -> str:  # fmt: skip
    """The handout's markdown; empty sections are left out. Lists arrive newest first and uncapped."""
    authors = ", ".join(paper.authors or [])
    byline = " · ".join(str(part) for part in (authors, paper.year, paper.doi and f"doi:{paper.doi}") if part)
    parts = [f"# {neutralise(paper.title)}", *([neutralise(byline)] if byline else []), f"paperlab://papers/{paper.id}"]
    if summary and summary.body.strip():
        parts += ["## Summary", "\n\n".join(_paragraphs(summary.body)) + _where(paper.id, summary)]
    if nuggets:
        parts += ["## Nuggets", "\n".join(_capped([_item(paper.id, n) for n in nuggets[:MAX_NUGGETS]], len(nuggets)))]
    if links:
        parts += ["## Links", "\n".join(_capped([_link(link) for link in links[:MAX_LINKS]], len(links)))]
    if problems:
        rows = [_item(paper.id, n) for n in problems[:MAX_PROBLEMS]]
        parts += ["## Open problems", "\n".join(_capped(rows, len(problems)))]
    return "\n\n".join(parts) + "\n"


async def _notes(session: AsyncSession, paper_id: uuid.UUID, kind: str) -> list[tuple[Note, HandoutNote]]:
    """The paper's notes of one kind, newest first, each with its first anchor on this paper."""
    query = (
        select(Note)
        .join(note_papers, note_papers.c.note_id == Note.id)
        .where(note_papers.c.paper_id == paper_id, Note.kind == kind)
        .order_by(Note.created_at.desc(), Note.id)
    )
    found = list(await session.scalars(query))
    anchors = select(note_anchors).where(
        note_anchors.c.note_id.in_([n.id for n in found]), note_anchors.c.paper_id == paper_id
    )
    first: dict[uuid.UUID, tuple[int, uuid.UUID | None]] = {}
    for row in sorted((await session.execute(anchors)).all(), key=lambda r: r.page):
        first.setdefault(row.note_id, (row.page, row.chunk_id))
    return [(n, HandoutNote(n.body, *first.get(n.id, (None, None)))) for n in found]


async def build_handout(session: AsyncSession, paper_id: uuid.UUID) -> Handout:
    """The paper's handout and its file name `<citekey>-handout.md`. Raises NotFound; Conflict(nothing_to_hand_out)
    when the paper has no reader summary, nugget, typed link or open problem."""
    paper = await get_paper(session, paper_id)
    summaries = [
        h
        for n, h in await _notes(session, paper_id, NoteKind.SUMMARY)
        if n.provenance in READER_SUMMARY and n.body.strip()
    ]
    nuggets = [h for _, h in await _notes(session, paper_id, NoteKind.NUGGET)]
    problems = [h for _, h in await _notes(session, paper_id, NoteKind.FUTURE_WORK)]
    links = await typed_links(session, paper_id)
    if not (summaries or nuggets or links or problems):
        raise Conflict("nothing_to_hand_out")
    await session.refresh(paper)  # rendering reads its fields synchronously: none may be expired
    key = bibtex_keys([csl_item(paper)])[str(paper.id)]
    markdown = render_handout(paper, summaries[0] if summaries else None, nuggets, links, problems)
    return Handout(f"{key}-handout.md", markdown)
