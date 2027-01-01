"""The five Cs draft (M81 §6): the model drafts the four Cs from the marks the reader kept. A draft is an llm_outputs
row (kind five_cs_draft); the reader saves the lines they keep as one five_cs note. Only this module writes both."""

import uuid
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chat.chat import Prepared
from app.core.history import note_changes
from app.core.notes.five_cs_rules import CS, LABELS, MIN_KEPT, DraftFilter, DraftLine, pick_marks
from app.core.notes.notes import DEFAULT_COLOR, NoteView, _link, _with_anchors
from app.core.papers.mark_rules import MARK_SET
from app.core.papers.marks import list_marks
from app.core.papers.papers import get_paper
from app.core.platform import prompts
from app.domain.errors import Conflict, InvalidInput, NotFound
from app.models import LLMOutput, Note, NoteKind, PaperMark, PaperStatus, Provenance
from app.providers.base import LLM

PROMPT_VERSION = 1
OUTPUT_KIND = "five_cs_draft"
SYSTEM_PROMPT, PROMPT_TEMPLATE = prompts.load("five_cs_draft", PROMPT_VERSION).split("\n<!-- prompt -->\n")
MARK_LABELS = dict(MARK_SET)
CLARITY = "Clarity"  # the reader's line: never drafted, always an empty row in the note


@dataclass(frozen=True)
class PreparedDraft:
    prepared: Prepared  # no passages: the kept marks are in the prompt
    paper_id: uuid.UUID
    mark_ids: list[uuid.UUID]  # mark_ids[k - 1] is [Mk]
    quotes: list[str]
    chunk_of: dict[uuid.UUID, uuid.UUID]


@dataclass(frozen=True)
class DraftLineView:
    c: str
    text: str
    marks: list[tuple[uuid.UUID, int]]  # (mark id, k)


@dataclass(frozen=True)
class DraftView:
    output_id: uuid.UUID
    created_at: datetime
    n_marks: int
    lines: list[DraftLineView]
    stale: bool  # a cited mark is gone or no longer kept


def _mark_line(k: int, mark: PaperMark) -> str:
    return f'[M{k}] {MARK_LABELS[mark.category]} (p.{mark.page}): "{mark.quote}"'


async def prepare_draft(session: AsyncSession, paper_id: uuid.UUID) -> PreparedDraft:
    """The prompt of the paper's draft: its kept marks in reading order, at most MAX_MARKS. Raises NotFound;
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
    return PreparedDraft(
        prepared, paper_id, [mark.id for mark in chosen], [mark.quote for mark in chosen],
        {mark.id: mark.chunk_id for mark in chosen},
    )  # fmt: skip


def _line(line: DraftLine, mark_ids: list[uuid.UUID]) -> str:
    cites = "".join(f"[M{mark_ids.index(mark_id) + 1}]" for mark_id in line.mark_ids)
    return f"{LABELS[line.c]}: {line.text} {cites}"


@dataclass
class DraftLines:
    """An LLM whose stream yields only the lines that survive the five Cs rules, rewritten in the canonical form, so
    the raw reply stays on the server (D118)."""

    llm: LLM
    prep: PreparedDraft
    raw: str = field(default="", init=False)

    def __post_init__(self):
        self.model, self.connection_name, self.host = self.llm.model, self.llm.connection_name, self.llm.host
        self.filter = DraftFilter(self.prep.mark_ids, self.prep.quotes)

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


def _stored(line: DraftLine) -> dict:
    return {"c": line.c, "text": line.text, "mark_ids": [str(mark_id) for mark_id in line.mark_ids]}


async def save_draft(
    session: AsyncSession, prep: PreparedDraft, lines: DraftLines, model: str, connection_name: str | None
) -> uuid.UUID:
    """Saves the draft's kept lines and the marks it was sent, as one llm_outputs row, in one commit. Returns its id."""
    found = lines.filter.lines
    chunks = dict.fromkeys(prep.chunk_of[mark_id] for line in found for mark_id in line.mark_ids)
    output_id = uuid.uuid4()
    output = LLMOutput(
        id=output_id, paper_id=prep.paper_id, kind=OUTPUT_KIND, content=lines.raw, source_chunks=list(chunks),
        whole_paper=False, model=model, connection_name=connection_name, prompt_version=PROMPT_VERSION,
        created_at=func.clock_timestamp(),  # now() is the transaction's start: two saves in one would tie
        check_result={
            "lines": [_stored(line) for line in found],
            "dropped": lines.filter.dropped,
            "marks": [str(mark_id) for mark_id in prep.mark_ids],
        },
    )  # fmt: skip
    session.add(output)
    await session.commit()
    return output_id


async def _live_marks(session: AsyncSession, ids: set[uuid.UUID]) -> set[uuid.UUID]:
    query = select(PaperMark.id).where(PaperMark.id.in_(ids), PaperMark.state == "kept")
    return set(await session.scalars(query)) if ids else set()


def _line_view(line: dict, k_of: dict[uuid.UUID, int]) -> DraftLineView:
    ids = [uuid.UUID(mark_id) for mark_id in line["mark_ids"]]
    return DraftLineView(line["c"], line["text"], [(mark_id, k_of[mark_id]) for mark_id in ids])


async def latest_draft(session: AsyncSession, paper_id: uuid.UUID) -> DraftView | None:
    """The paper's newest draft, or None. Raises NotFound."""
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
    cited = {uuid.UUID(i) for line in result["lines"] for i in line["mark_ids"]}
    stale = not cited <= await _live_marks(session, cited)
    lines = [_line_view(line, k_of) for line in result["lines"]]
    return DraftView(output.id, output.created_at, len(k_of), lines, stale)


async def save_draft_note(
    session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, keep: list[str]
) -> NoteView:
    """One five_cs note from the kept lines of a draft, in template order; the C labels not kept stay as empty rows.
    Raises NotFound(draft_not_found); InvalidInput(nothing_kept | bad_keep); Conflict(draft_stale)."""
    output = await session.get(LLMOutput, output_id)
    if output is None or output.kind != OUTPUT_KIND or output.paper_id != paper_id:
        raise NotFound("draft_not_found")
    if not keep:
        raise InvalidInput("nothing_kept")
    by_c = {line["c"]: line for line in output.check_result["lines"]}
    if len(set(keep)) != len(keep) or any(c not in by_c for c in keep):
        raise InvalidInput("bad_keep")
    kept_ids = {uuid.UUID(i) for c in keep for i in by_c[c]["mark_ids"]}
    if kept_ids - await _live_marks(session, kept_ids):
        raise Conflict("draft_stale")
    body = "\n".join(_row(c, by_c[c]["text"] if c in keep else "") for c in CS) + f"\n{CLARITY}:"
    note = Note(body=body, provenance=Provenance.LLM, color=DEFAULT_COLOR, kind=NoteKind.FIVE_CS, source_id=output_id)
    session.add(note)
    await session.flush()
    await _link(session, note.id, [paper_id])
    await note_changes.created(session, [note.id])
    await session.commit()
    await session.refresh(note)
    return (await _with_anchors(session, [note]))[0]


def _row(c: str, text: str) -> str:
    return f"{LABELS[c]}: {text}" if text else f"{LABELS[c]}:"
