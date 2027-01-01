"""The nuggets draft (M83 §1): the model suggests nuggets from the marks the reader kept, and the reader keeps or drops
each line. A draft is an llm_outputs row (kind nuggets_draft); a kept line is one nugget note (provenance llm,
source_id = the draft, source_block = the line's index), anchored at its marks. Only this module writes both."""

import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from sqlalchemy import func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chat.chat import Prepared
from app.core.history import note_changes
from app.core.notes.five_cs_draft import MARK_LABELS
from app.core.notes.five_cs_rules import MIN_KEPT, pick_marks
from app.core.notes.notes import DEFAULT_COLOR, NoteView, _link, _with_anchors, queue_embed
from app.core.notes.nugget_rules import LABELS, NuggetFilter, NuggetLine
from app.core.papers.marks import list_marks
from app.core.papers.papers import get_paper
from app.core.platform import prompts
from app.domain.errors import Conflict, NotFound
from app.models import LLMOutput, Note, NoteKind, PaperMark, PaperStatus, Provenance, note_anchors, note_papers
from app.providers.base import LLM

PROMPT_VERSION = 1
OUTPUT_KIND = "nuggets_draft"
SYSTEM_PROMPT, PROMPT_TEMPLATE = prompts.load("nuggets", PROMPT_VERSION).split("\n<!-- prompt -->\n")
State = Literal["offered", "kept", "dropped"]


@dataclass(frozen=True)
class PreparedNuggets:
    prepared: Prepared  # no passages: the kept marks are in the prompt
    paper_id: uuid.UUID
    mark_ids: list[uuid.UUID]  # mark_ids[k - 1] is [Mk]
    quotes: list[str]
    chunk_of: dict[uuid.UUID, uuid.UUID]
    backed: frozenset[uuid.UUID]  # marks a kept nugget of this paper already rests on


@dataclass(frozen=True)
class NuggetMarkView:
    id: uuid.UUID
    k: int  # the [Mk] the reply cited
    quote: str  # from the server, so the line always shows what it rests on, even once the mark is dropped
    page: int
    kept: bool


@dataclass(frozen=True)
class NuggetLineView:
    index: int
    type: str
    text: str
    marks: list[NuggetMarkView]
    state: State
    note_id: uuid.UUID | None


@dataclass(frozen=True)
class NuggetDraftView:
    output_id: uuid.UUID
    created_at: datetime
    n_marks: int
    stale: bool  # a cited mark of an offered line is gone or no longer kept
    lines: list[NuggetLineView]


def _mark_line(k: int, mark: PaperMark) -> str:
    return f'[M{k}] {MARK_LABELS[mark.category]} (p.{mark.page}): "{mark.quote}"'


async def _kept_notes(session: AsyncSession, paper_id: uuid.UUID) -> dict[tuple[uuid.UUID, int], uuid.UUID]:
    """(draft id, line index) → note id, for the paper's live notes that came from a nuggets draft. Any kind: a kept
    nugget the reader re-kinded still settles its line, as `_existing` sees it."""
    query = (
        select(Note.source_id, Note.source_block, Note.id)
        .join(note_papers, note_papers.c.note_id == Note.id)
        .join(LLMOutput, LLMOutput.id == Note.source_id)
        .where(
            note_papers.c.paper_id == paper_id, LLMOutput.kind == OUTPUT_KIND, Note.source_block.is_not(None),
        )
    )  # fmt: skip
    return {(source_id, block): note_id for source_id, block, note_id in (await session.execute(query)).all()}


async def _backed(session: AsyncSession, paper_id: uuid.UUID) -> frozenset[uuid.UUID]:
    kept = await _kept_notes(session, paper_id)
    if not kept:
        return frozenset()
    outputs = await session.scalars(select(LLMOutput).where(LLMOutput.id.in_({source for source, _ in kept})))
    lines = {output.id: output.check_result["lines"] for output in outputs}
    return frozenset(
        uuid.UUID(mark_id)
        for source, index in kept
        if index < len(lines.get(source, []))
        for mark_id in lines[source][index]["mark_ids"]
    )


async def prepare_nuggets(session: AsyncSession, paper_id: uuid.UUID) -> PreparedNuggets:
    """The prompt of the paper's nuggets draft: its kept marks in reading order. Raises NotFound;
    Conflict (paper_not_ready | no_kept_marks)."""
    paper = await get_paper(session, paper_id)
    if paper.status != PaperStatus.READY:
        raise Conflict("paper_not_ready")
    found, _ = await list_marks(session, paper_id)
    kept = [mark for mark in found if mark.state == "kept"]
    if len(kept) < MIN_KEPT:
        raise Conflict("no_kept_marks")
    chosen = pick_marks(kept, section_of=lambda mark: mark.section_chunk_id)
    lines = [_mark_line(k, mark) for k, mark in enumerate(chosen, start=1)]
    prompt = PROMPT_TEMPLATE.format(title=paper.title, marks="\n".join(lines))
    prepared = Prepared(
        sources=[], system=SYSTEM_PROMPT, prompt=prompt, whole_paper=False, prompt_version=PROMPT_VERSION
    )
    return PreparedNuggets(
        prepared, paper_id, [mark.id for mark in chosen], [mark.quote for mark in chosen],
        {mark.id: mark.chunk_id for mark in chosen}, await _backed(session, paper_id),
    )  # fmt: skip


def _line(line: NuggetLine, mark_ids: list[uuid.UUID]) -> str:
    cites = "".join(f"[M{mark_ids.index(mark_id) + 1}]" for mark_id in line.mark_ids)
    return f"{LABELS[line.type]}: {line.text} {cites}"


@dataclass
class NuggetLines:
    """An LLM whose stream yields only the lines that survive the nugget rules, rewritten in the canonical form, so
    the raw reply stays on the server (D118)."""

    llm: LLM
    prep: PreparedNuggets
    raw: str = field(default="", init=False)

    def __post_init__(self):
        self.model, self.connection_name, self.host = self.llm.model, self.llm.connection_name, self.llm.host
        self.filter = NuggetFilter(self.prep.mark_ids, self.prep.quotes, self.prep.backed)

    async def stream(self, system: str, prompt: str):
        buffer = ""
        async for token in self.llm.stream(system, prompt):
            self.raw += token
            buffer += token
            *done, buffer = buffer.split("\n")
            for raw_line in done:
                if line := self.filter.feed(raw_line):
                    yield f"{_line(line, self.prep.mark_ids)}\n"
        if line := self.filter.feed(buffer):
            yield f"{_line(line, self.prep.mark_ids)}\n"


async def save_nuggets(
    session: AsyncSession, prep: PreparedNuggets, lines: NuggetLines, model: str, connection_name: str | None
) -> uuid.UUID:
    """Saves the draft's kept lines and the marks it was sent, as one llm_outputs row, in one commit. Returns its id."""
    found = lines.filter.lines
    chunks = dict.fromkeys(prep.chunk_of[mark_id] for line in found for mark_id in line.mark_ids)
    output_id = uuid.uuid4()
    session.add(
        LLMOutput(
            id=output_id, paper_id=prep.paper_id, kind=OUTPUT_KIND, content=lines.raw, source_chunks=list(chunks),
            whole_paper=False, model=model, connection_name=connection_name, prompt_version=PROMPT_VERSION,
            created_at=func.clock_timestamp(),  # now() is the transaction's start: two saves in one would tie
            check_result={
                "lines": [
                    {"type": line.type, "text": line.text, "mark_ids": [str(i) for i in line.mark_ids]}
                    for line in found
                ],
                "dropped": lines.filter.dropped,
                "marks": [str(mark_id) for mark_id in prep.mark_ids],
                "dropped_lines": [],
            },
        )
    )  # fmt: skip
    await session.commit()
    return output_id


async def _live_marks(session: AsyncSession, ids: set[uuid.UUID]) -> set[uuid.UUID]:
    query = select(PaperMark.id).where(PaperMark.id.in_(ids), PaperMark.state == "kept")
    return set(await session.scalars(query)) if ids else set()


def _mark_ids(line: dict) -> list[uuid.UUID]:
    return [uuid.UUID(mark_id) for mark_id in line["mark_ids"]]


async def latest_nuggets(session: AsyncSession, paper_id: uuid.UUID) -> NuggetDraftView | None:
    """The paper's newest nuggets draft, or None. Raises NotFound."""
    await get_paper(session, paper_id)
    query = (
        select(LLMOutput)
        .where(LLMOutput.paper_id == paper_id, LLMOutput.kind == OUTPUT_KIND)
        .order_by(LLMOutput.created_at.desc(), LLMOutput.id)
        .limit(1)
    )
    output = await session.scalar(query)
    if output is None:
        return None
    result = output.check_result
    k_of = {uuid.UUID(mark_id): k for k, mark_id in enumerate(result["marks"], start=1)}
    kept = await _kept_notes(session, paper_id)
    dropped = set(result.get("dropped_lines", []))
    cited_ids = {mark_id for line in result["lines"] for mark_id in _mark_ids(line)}
    rows = await session.scalars(select(PaperMark).where(PaperMark.id.in_(cited_ids))) if cited_ids else []
    by_id = {mark.id: mark for mark in rows}
    views = []
    for index, line in enumerate(result["lines"]):
        note_id = kept.get((output.id, index))
        state: State = "kept" if note_id else "dropped" if index in dropped else "offered"
        marks = [
            NuggetMarkView(i, k_of[i], by_id[i].quote, by_id[i].page, by_id[i].state == "kept")
            for i in _mark_ids(line)
            if i in by_id  # a deleted mark (its paper re-ingested) has nothing left to show
        ]
        views.append(NuggetLineView(index, line["type"], line["text"], marks, state, note_id))
    offered = [view for view in views if view.state == "offered"]
    stale = any(not mark.kept for view in offered for mark in view.marks) or any(
        len(view.marks) < len(result["lines"][view.index]["mark_ids"]) for view in offered
    )
    return NuggetDraftView(output.id, output.created_at, len(k_of), stale, views)


async def _draft_line(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int):
    output = await session.get(LLMOutput, output_id)
    if output is None or output.kind != OUTPUT_KIND or output.paper_id != paper_id:
        raise NotFound("draft_not_found")
    lines = output.check_result["lines"]
    if not 0 <= index < len(lines):
        raise NotFound("line_not_found")
    return output, lines[index]


async def _existing(session: AsyncSession, output_id: uuid.UUID, index: int) -> Note | None:
    return await session.scalar(select(Note).where(Note.source_id == output_id, Note.source_block == index))


async def keep_nugget(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int) -> NoteView:
    """One nugget note from line `index` of a draft, anchored at its marks; keeping it again returns the same note.
    Keeping a dropped line (a stale tab) keeps it: the note wins over the drop. Raises NotFound(draft_not_found |
    line_not_found); Conflict(draft_stale) when a cited mark is no longer kept."""
    output, line = await _draft_line(session, paper_id, output_id, index)
    if existing := await _existing(session, output_id, index):
        return (await _with_anchors(session, [existing]))[0]
    ids = _mark_ids(line)
    if set(ids) - await _live_marks(session, set(ids)):
        raise Conflict("draft_stale")
    marks = {mark.id: mark for mark in await session.scalars(select(PaperMark).where(PaperMark.id.in_(ids)))}
    note = Note(
        body=f"{LABELS[line['type']]}: {line['text']}", provenance=Provenance.LLM, color=DEFAULT_COLOR,
        kind=NoteKind.NUGGET, source_id=output.id, source_block=index,
    )  # fmt: skip
    try:
        session.add(note)
        await session.flush()
    except IntegrityError:  # a second Keep of the same line won the race
        await session.rollback()
        existing = await _existing(session, output_id, index)
        return (await _with_anchors(session, [existing]))[0]
    await _link(session, note.id, [paper_id])
    spots: dict[tuple, dict] = {}
    for mark in (marks[mark_id] for mark_id in ids):
        # note_anchors' key compares bbox as jsonb, where 72 equals 72.0: two marks on one spot are one anchor
        key = (mark.page, tuple(tuple(float(x) for x in rect) for rect in mark.bbox))
        spots.setdefault(key, {
            "note_id": note.id, "paper_id": paper_id, "page": mark.page, "bbox": mark.bbox, "quoted_text": mark.quote,
        })  # fmt: skip
    await session.execute(insert(note_anchors), list(spots.values()))
    await note_changes.created(session, [note.id])
    await session.commit()
    await session.refresh(note)
    await queue_embed(note.id)
    return (await _with_anchors(session, [note]))[0]


async def drop_nugget(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int) -> None:
    """Hides line `index` of a draft for good. Raises NotFound(draft_not_found | line_not_found);
    Conflict(line_kept) when the line is already a note."""
    await _draft_line(session, paper_id, output_id, index)
    if await _existing(session, output_id, index):
        raise Conflict("line_kept")
    # locked: two drops at once (two tabs) must not each write back a list missing the other's index
    locked = select(LLMOutput).where(LLMOutput.id == output_id).with_for_update()
    output = await session.scalar(locked.execution_options(populate_existing=True))
    result = output.check_result
    dropped = sorted({*result.get("dropped_lines", []), index})
    output.check_result = {**result, "dropped_lines": dropped}  # a new dict: JSONB changes in place go unseen
    await session.commit()
