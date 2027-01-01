"""The open-problems draft (M83 §3): the model drafts questions the paper leaves open, from the reader's kept nuggets,
kept assumption marks, the rebuild check's Not challenged and Missing lines and this paper's contradicting links; the
reader keeps or drops each line. A draft is an llm_outputs row (kind open_problems_draft); a kept line is one
future_work note (provenance llm, source_id = the draft, source_block = the line's index). Only this module writes
both."""

import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from sqlalchemy import func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chat.chat import Prepared
from app.core.history import note_changes
from app.core.notes.checks import list_checks
from app.core.notes.notes import DEFAULT_COLOR, NoteView, _link, _with_anchors, queue_embed
from app.core.notes.open_problem_rules import ProblemFilter, ProblemLine
from app.core.papers.links_draft import typed_links
from app.core.papers.marks import list_marks
from app.core.papers.papers import get_paper
from app.core.platform import prompts
from app.domain.errors import Conflict, NotFound
from app.models import LLMOutput, Note, NoteKind, PaperMark, PaperStatus, Provenance, note_anchors, note_papers
from app.providers.base import LLM

PROMPT_VERSION = 1
OUTPUT_KIND = "open_problems_draft"
MAX_NUGGETS = 10
MAX_ASSUMPTIONS = 10
MAX_LINKS = 5
REBUILD_VERDICTS = {"not_challenged": "Not challenged", "missing": "Missing"}
SYSTEM_PROMPT, PROMPT_TEMPLATE = prompts.load("open_problems", PROMPT_VERSION).split("\n<!-- prompt -->\n")
State = Literal["offered", "kept", "dropped"]


@dataclass(frozen=True)
class PreparedProblems:
    prepared: Prepared  # no passages: the inputs are in the prompt
    paper_id: uuid.UUID
    inputs: dict[str, dict]  # tag → {"text": what the prompt showed, plus "note_id" (N) or "mark_id" (M)}


@dataclass(frozen=True)
class ProblemLineView:
    index: int
    text: str
    cites: list[tuple[str, str]]  # (tag, the input's text), so the line shows what it rests on
    state: State
    note_id: uuid.UUID | None


@dataclass(frozen=True)
class ProblemsDraftView:
    output_id: uuid.UUID
    created_at: datetime
    lines: list[ProblemLineView]


async def _nuggets(session: AsyncSession, paper_id: uuid.UUID) -> list[Note]:
    query = (
        select(Note)
        .join(note_papers, note_papers.c.note_id == Note.id)
        .where(note_papers.c.paper_id == paper_id, Note.kind == NoteKind.NUGGET)
        .order_by(Note.created_at, Note.id)
        .limit(MAX_NUGGETS)
    )
    return list(await session.scalars(query))


async def _rebuild_lines(session: AsyncSession, paper_id: uuid.UUID) -> list[tuple[str, str]]:
    """(verdict, text) of the Not challenged and Missing lines of the newest check of a reconstruction note."""
    checks = await list_checks(session, paper_id)
    kinds = dict(
        (await session.execute(select(Note.id, Note.kind).where(Note.id.in_([c.note_id for c in checks])))).all()
    )
    rebuilds = [c for c in checks if kinds.get(c.note_id) == NoteKind.RECONSTRUCTION]
    if not rebuilds:
        return []
    newest = max(rebuilds, key=lambda c: (c.output.created_at, c.output.id))
    return [(line.verdict, line.text) for line in newest.lines if line.verdict in REBUILD_VERDICTS]


async def prepare_problems(session: AsyncSession, paper_id: uuid.UUID) -> PreparedProblems:
    """The prompt of the paper's open-problems draft. Raises NotFound; Conflict(paper_not_ready | nothing_to_draft)
    when there is no kept nugget and no Not challenged or Missing line."""
    paper = await get_paper(session, paper_id)
    if paper.status != PaperStatus.READY:
        raise Conflict("paper_not_ready")
    nuggets, rebuild = await _nuggets(session, paper_id), await _rebuild_lines(session, paper_id)
    if not nuggets and not rebuild:
        raise Conflict("nothing_to_draft")
    found, _ = await list_marks(session, paper_id)
    assumptions = [m for m in found if m.state == "kept" and m.category == "assumption"][:MAX_ASSUMPTIONS]
    links = [link for link in await typed_links(session, paper_id) if link.kind == "contradicts"][:MAX_LINKS]
    inputs: dict[str, dict] = {}
    inputs |= {f"N{k}": {"text": n.body, "note_id": str(n.id)} for k, n in enumerate(nuggets, 1)}
    inputs |= {
        f"M{k}": {"text": f'(p.{m.page}) "{m.quote}"', "mark_id": str(m.id)} for k, m in enumerate(assumptions, 1)
    }
    inputs |= {f"R{k}": {"text": f"{REBUILD_VERDICTS[v]}: {t}"} for k, (v, t) in enumerate(rebuild, 1)}
    inputs |= {f"L{k}": {"text": f'Contradicts "{link.other_title}": {link.label}'} for k, link in enumerate(links, 1)}

    def block(letter: str) -> str:
        return "\n".join(f"[{tag}] {i['text']}" for tag, i in inputs.items() if tag[0] == letter) or "(none)"

    prompt = PROMPT_TEMPLATE.format(
        title=paper.title, nuggets=block("N"), assumptions=block("M"), rebuild=block("R"), links=block("L")
    )
    prepared = Prepared(
        sources=[], system=SYSTEM_PROMPT, prompt=prompt, whole_paper=False, prompt_version=PROMPT_VERSION
    )
    return PreparedProblems(prepared, paper_id, inputs)


def _line(line: ProblemLine) -> str:
    return f"Open problem: {line.text} {''.join(f'[{tag}]' for tag in line.cites)}"


@dataclass
class ProblemLines:
    """An LLM whose stream yields only the lines that survive the rules, in the canonical form, so the raw reply stays
    on the server (D118)."""

    llm: LLM
    prep: PreparedProblems
    raw: str = field(default="", init=False)

    def __post_init__(self):
        self.model, self.connection_name, self.host = self.llm.model, self.llm.connection_name, self.llm.host
        self.filter = ProblemFilter({tag: i["text"] for tag, i in self.prep.inputs.items()})

    async def stream(self, system: str, prompt: str):
        buffer = ""
        async for token in self.llm.stream(system, prompt):
            self.raw += token
            buffer += token
            *done, buffer = buffer.split("\n")
            for raw_line in done:
                if line := self.filter.feed(raw_line):
                    yield f"{_line(line)}\n"
        if line := self.filter.feed(buffer):
            yield f"{_line(line)}\n"


async def save_problems(
    session: AsyncSession, prep: PreparedProblems, lines: ProblemLines, model: str, connection_name: str | None
) -> uuid.UUID:
    """Saves the draft's kept lines and the inputs it was sent, as one llm_outputs row, in one commit. Returns its
    id."""
    output_id = uuid.uuid4()
    session.add(
        LLMOutput(
            id=output_id, paper_id=prep.paper_id, kind=OUTPUT_KIND, content=lines.raw, source_chunks=[],
            whole_paper=False, model=model, connection_name=connection_name, prompt_version=PROMPT_VERSION,
            created_at=func.clock_timestamp(),  # now() is the transaction's start: two saves in one would tie
            check_result={
                "lines": [{"text": line.text, "cites": line.cites} for line in lines.filter.lines],
                "inputs": prep.inputs, "dropped": lines.filter.dropped, "dropped_lines": [],
            },
        )
    )  # fmt: skip
    await session.commit()
    return output_id


async def _kept_notes(session: AsyncSession, output_id: uuid.UUID) -> dict[int, uuid.UUID]:
    """Line index → note id, for the draft's lines kept as notes that still exist."""
    query = select(Note.source_block, Note.id).where(Note.source_id == output_id, Note.source_block.is_not(None))
    return dict((await session.execute(query)).all())


async def latest_problems(session: AsyncSession, paper_id: uuid.UUID) -> ProblemsDraftView | None:
    """The paper's newest open-problems draft, or None. Raises NotFound."""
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
    kept, dropped = await _kept_notes(session, output.id), set(result["dropped_lines"])
    views = [
        ProblemLineView(
            index,
            line["text"],
            [(tag, result["inputs"][tag]["text"]) for tag in line["cites"]],
            "kept" if index in kept else "dropped" if index in dropped else "offered",
            kept.get(index),
        )  # fmt: skip
        for index, line in enumerate(result["lines"])
    ]
    return ProblemsDraftView(output.id, output.created_at, views)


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


async def _spots(session: AsyncSession, paper_id: uuid.UUID, inputs: dict, cites: list[str]) -> list[dict]:
    """The anchors a kept line takes: its cited marks' spots, then its cited nuggets' anchors on this paper, each spot
    once. Gone marks and nuggets give nothing; rebuild lines and links have no spot."""
    mark_ids = [uuid.UUID(inputs[tag]["mark_id"]) for tag in cites if tag[0] == "M"]
    note_ids = [uuid.UUID(inputs[tag]["note_id"]) for tag in cites if tag[0] == "N"]
    found = [
        (mark.page, mark.bbox, mark.quote)
        for mark in await session.scalars(select(PaperMark).where(PaperMark.id.in_(mark_ids)))
    ]
    anchors = select(note_anchors).where(note_anchors.c.note_id.in_(note_ids), note_anchors.c.paper_id == paper_id)
    found += [(row.page, row.bbox, row.quoted_text) for row in (await session.execute(anchors)).all()]
    spots: dict[tuple, dict] = {}
    for page, bbox, quote in found:
        # note_anchors' key compares bbox as jsonb, where 72 equals 72.0: two equal spots are one anchor
        key = (page, tuple(tuple(float(x) for x in rect) for rect in bbox))
        spots.setdefault(key, {"paper_id": paper_id, "page": page, "bbox": bbox, "quoted_text": quote})
    return list(spots.values())


async def keep_problem(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int) -> NoteView:
    """One future_work note from line `index` of a draft; keeping it again returns the same note, and keeping a dropped
    line keeps it. Raises NotFound(draft_not_found | line_not_found)."""
    output, line = await _draft_line(session, paper_id, output_id, index)
    if existing := await _existing(session, output_id, index):
        return (await _with_anchors(session, [existing]))[0]
    inputs = output.check_result["inputs"]
    nugget = next((inputs[tag]["text"] for tag in line["cites"] if tag[0] == "N"), None)
    note = Note(
        body=line["text"] + (f"\nFrom: {nugget}" if nugget else ""), provenance=Provenance.LLM, color=DEFAULT_COLOR,
        kind=NoteKind.FUTURE_WORK, source_id=output.id, source_block=index,
    )  # fmt: skip
    try:
        session.add(note)
        await session.flush()
    except IntegrityError:  # a second Keep of the same line won the race
        await session.rollback()
        if (existing := await _existing(session, output_id, index)) is None:
            raise  # some other failure: say what it was
        return (await _with_anchors(session, [existing]))[0]
    await _link(session, note.id, [paper_id])
    if spots := await _spots(session, paper_id, inputs, line["cites"]):
        await session.execute(insert(note_anchors), [{"note_id": note.id, **spot} for spot in spots])
    await note_changes.created(session, [note.id])
    await session.commit()
    await session.refresh(note)
    await queue_embed(note.id)
    return (await _with_anchors(session, [note]))[0]


async def drop_problem(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int) -> None:
    """Hides line `index` of a draft for good. Raises NotFound(draft_not_found | line_not_found);
    Conflict(line_kept) when the line is already a note."""
    await _draft_line(session, paper_id, output_id, index)
    if await _existing(session, output_id, index):
        raise Conflict("line_kept")
    # locked: two drops at once (two tabs) must not each write back a list missing the other's index
    locked = select(LLMOutput).where(LLMOutput.id == output_id).with_for_update()
    output = await session.scalar(locked.execution_options(populate_existing=True))
    result = output.check_result
    output.check_result = {**result, "dropped_lines": sorted({*result["dropped_lines"], index})}  # a new dict
    await session.commit()
