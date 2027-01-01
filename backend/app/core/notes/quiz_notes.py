"""The quiz's listing (M80 §7) and a section's Q&A note (§6). Reads rounds and outputs; the note is the only write."""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history import note_changes
from app.core.notes import ai_notes
from app.core.notes.notes import DEFAULT_COLOR, NoteView, _link, _with_anchors, queue_embed
from app.core.papers import sections
from app.core.papers.papers import get_paper
from app.domain.errors import Conflict
from app.models import Chunk, LLMOutput, Note, NoteKind, Provenance, QuizRound, note_anchors

STEP_LABELS = {"problem": "problem", "why_hard": "why it's hard", "key_idea": "key idea", "evidence": "evidence",
               "assumed": "what's assumed"}  # fmt: skip
QUOTED_VERDICTS = ("missed", "wrong")  # the Q&A note carries only these lines' quotes (§6)


@dataclass(frozen=True)
class QuizLineView:
    verdict: str
    text: str
    quote: str | None  # as the paper has it; a Wrong line that says the section never does has none
    chunk_id: uuid.UUID | None
    page: int | None


@dataclass(frozen=True)
class CheckView:
    lines: list[QuizLineView]
    dropped: int
    model: str
    created_at: datetime


@dataclass(frozen=True)
class RoundView:
    id: uuid.UUID
    step: str
    question: str
    answer: str | None
    answered_at: datetime | None
    check: CheckView | None
    saved: bool
    skipped: bool  # no answer, and a later round in the same section
    cut: bool


@dataclass(frozen=True)
class SectionRounds:
    chunk_id: uuid.UUID
    rounds: list[RoundView]


async def _load(
    session: AsyncSession, rows: list[QuizRound]
) -> tuple[dict[uuid.UUID, LLMOutput], dict[uuid.UUID, int]]:
    """The questions and checks of these rounds, by id, and the page of every chunk they cite."""
    ids = list({r.question_id for r in rows} | {r.check_id for r in rows if r.check_id is not None})
    outputs = {o.id: o for o in await session.scalars(select(LLMOutput).where(LLMOutput.id.in_(ids)))} if ids else {}
    cited = list({i for o in outputs.values() for i in o.source_chunks})
    pages = (
        dict((await session.execute(select(Chunk.id, Chunk.page).where(Chunk.id.in_(cited)))).all()) if cited else {}
    )
    return outputs, pages


def _line_view(line: dict, source_chunks: list[uuid.UUID], pages: dict[uuid.UUID, int]) -> QuizLineView:
    chunk_id = source_chunks[line["passage"]] if line["passage"] is not None else None
    return QuizLineView(line["verdict"], line["text"], line["quote"], chunk_id, pages.get(chunk_id))


def _check_view(check: LLMOutput, pages: dict[uuid.UUID, int]) -> CheckView:
    result = check.check_result or {"lines": [], "dropped": 0}  # judged once, at save
    lines = [_line_view(line, check.source_chunks, pages) for line in result["lines"]]
    return CheckView(lines, result["dropped"], check.model, check.created_at)


def _round_views(rounds: list[QuizRound], outputs: dict[uuid.UUID, LLMOutput], pages: dict) -> list[RoundView]:
    last = len(rounds) - 1
    views = []
    for index, round_ in enumerate(rounds):
        check = outputs.get(round_.check_id) if round_.check_id is not None else None
        views.append(
            RoundView(
                id=round_.id,
                step=round_.step,
                question=outputs[round_.question_id].question,
                answer=round_.answer,
                answered_at=round_.answered_at,
                check=_check_view(check, pages) if check is not None else None,
                saved=round_.note_id is not None,
                skipped=round_.answer is None and index < last,
                cut=round_.cut,
            )
        )
    return views


async def list_quiz(session: AsyncSession, paper_id: uuid.UUID) -> list[SectionRounds]:
    """The paper's rounds grouped by section, in reading order. A section that no longer starts one (a re-ingest or a
    merge) comes last under its own chunk id. Raises NotFound."""
    await get_paper(session, paper_id)
    query = select(QuizRound).where(QuizRound.paper_id == paper_id).order_by(QuizRound.created_at, QuizRound.id)
    rows = list(await session.scalars(query))
    outputs, pages = await _load(session, rows)
    reading = {s.first_chunk_id: i for i, s in enumerate(await sections.paper_sections(session, paper_id))}
    groups: dict[uuid.UUID, list[QuizRound]] = {}
    for round_ in rows:
        groups.setdefault(round_.section_chunk_id, []).append(round_)
    order = sorted(groups, key=lambda chunk_id: reading.get(chunk_id, len(reading)))
    return [SectionRounds(chunk_id, _round_views(groups[chunk_id], outputs, pages)) for chunk_id in order]


def _qa_block(view: RoundView) -> str:
    """One round as §6 writes it: the question, the reader's answer, then the quotes of its Missed and Wrong lines."""
    lines = [f"**Q ({STEP_LABELS[view.step]}):** {view.question}", f"**My answer:** {view.answer}"]
    for line in view.check.lines if view.check else []:
        if line.verdict in QUOTED_VERDICTS and line.quote is not None:
            cite = f" (p.{line.page})" if line.page is not None else ""
            lines.append(f'> "{line.quote}"{cite}')
    return "\n".join(lines)


async def save_section_note(session: AsyncSession, paper_id: uuid.UUID, chunk_id: uuid.UUID) -> NoteView:
    """One qa note for the section's answered rounds not saved yet, oldest first, anchored on the section's chunk.
    Raises NotFound; Conflict(nothing_to_save); InvalidInput(STALE_CHUNK) when the chunk is gone."""
    await get_paper(session, paper_id)
    query = select(QuizRound).where(
        QuizRound.paper_id == paper_id,
        QuizRound.section_chunk_id == chunk_id,
        QuizRound.answer.is_not(None),
        QuizRound.note_id.is_(None),
    )  # fmt: skip
    rows = list(await session.scalars(query.order_by(QuizRound.created_at, QuizRound.id)))
    if not rows:
        raise Conflict("nothing_to_save")
    outputs, pages = await _load(session, rows)
    body = "\n\n".join(_qa_block(view) for view in _round_views(rows, outputs, pages))
    paper_ids, anchors = await ai_notes._chunk_anchors(session, [chunk_id])
    note = Note(body=body, provenance=Provenance.HUMAN, color=DEFAULT_COLOR, kind=NoteKind.QA)
    session.add(note)
    await session.flush()
    await _link(session, note.id, paper_ids)
    if anchors:
        await session.execute(insert(note_anchors), [{**row, "note_id": note.id} for row in anchors])
    for round_ in rows:
        round_.note_id = note.id
    await note_changes.created(session, [note.id])
    await session.commit()
    await session.refresh(note)
    await queue_embed(note.id)
    return (await _with_anchors(session, [note]))[0]
