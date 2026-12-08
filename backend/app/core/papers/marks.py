"""The pass-1 marks (M81 §2): sentences a model suggests for the four categories, one section at a time, each placed on
its page. Only this module writes paper_marks. The API streams a run over it and the reader decides each mark."""

import uuid
from dataclasses import dataclass

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chat.chat import Prepared, chunk_sources, cut_to_budget
from app.core.chat.chat_context import format_context
from app.core.chat.retrieval import RetrievedChunk
from app.core.notes.ai_notes import place_in_chunk
from app.core.papers import sections
from app.core.papers.mark_rules import CATEGORIES, ParsedMark, parse_marks
from app.core.papers.papers import get_paper
from app.core.platform import prompts
from app.domain.errors import Conflict, InvalidInput, NotFound
from app.models import Chunk, LLMOutput, Paper, PaperMark, PaperStatus

PROMPT_VERSION = 1
OUTPUT_KIND = "marks"
SYSTEM_PROMPT, PROMPT_TEMPLATE = prompts.load("marks", PROMPT_VERSION).split("\n<!-- prompt -->\n")
BACK_ROLE = "back"
NO_TITLE = "untitled (the text before the first heading)"
DECIDABLE = ("kept", "dropped")


@dataclass(frozen=True)
class SectionJob:
    section: sections.Section
    prepared: Prepared
    passages: list[RetrievedChunk]
    cut: bool  # the section didn't fit the budget: only its first part was sent


@dataclass(frozen=True)
class SectionResult:
    marks: list[PaperMark]
    kept: int
    dropped: int
    cut: bool


def _job(paper: Paper, section: sections.Section, every: list[RetrievedChunk]) -> SectionJob:
    passages = cut_to_budget(every)
    prompt = PROMPT_TEMPLATE.format(
        title=paper.title,
        section=section.title or NO_TITLE,
        role=section.role,
        context=format_context(paper, passages),
    )
    prepared = Prepared(
        sources=passages, system=SYSTEM_PROMPT, prompt=prompt, whole_paper=False, prompt_version=PROMPT_VERSION
    )
    return SectionJob(section, prepared, passages, cut=len(passages) < len(every))


async def prepare_run(session: AsyncSession, paper_id: uuid.UUID) -> list[SectionJob]:
    """One job per section that isn't back matter and has text, in reading order. Raises NotFound; Conflict
    (needs_full_text | paper_not_ready | no_sections)."""
    paper = await get_paper(session, paper_id)
    if not paper.has_pdf:
        raise Conflict("needs_full_text")
    if paper.status != PaperStatus.READY:
        raise Conflict("paper_not_ready")
    jobs = []
    for section in await sections.paper_sections(session, paper_id):
        if section.role == BACK_ROLE:
            continue
        every = await chunk_sources(session, Chunk.id.in_(section.chunk_ids))
        if every:
            jobs.append(_job(paper, section, every))
    if not jobs:
        raise Conflict("no_sections")
    return jobs


async def _place(
    session: AsyncSession, paper_id: uuid.UUID, job: SectionJob, parsed: list[ParsedMark], output_id: uuid.UUID
) -> list[PaperMark]:
    """The marks whose quote the passage's chunk holds, each with its page and rects; the others are left out."""
    placed = []
    for mark in parsed:
        chunk = await session.get(Chunk, job.passages[mark.passage].id)
        spot = await place_in_chunk(session, paper_id, chunk, mark.quote)
        if spot is not None:
            page, bbox = spot
            placed.append(
                PaperMark(
                    paper_id=paper_id, chunk_id=chunk.id, section_chunk_id=job.section.first_chunk_id,
                    category=mark.category, quote=mark.quote, page=page, bbox=bbox, state="suggested",
                    output_id=output_id,
                )
            )  # fmt: skip
    return placed


async def save_section(
    session: AsyncSession, paper_id: uuid.UUID, job: SectionJob, content: str, model: str, connection_name: str | None
) -> SectionResult:
    """Replaces the section's suggested marks with the marks of its raw reply, as one llm_outputs row, in one commit.
    A repeat of a quote the paper already has (any state, after the replacement) is dropped, so the reader never sees
    one sentence twice. A section a stopped run never reaches keeps its suggestions."""
    await session.execute(
        delete(PaperMark).where(
            PaperMark.paper_id == paper_id,
            PaperMark.section_chunk_id == job.section.first_chunk_id,
            PaperMark.state == "suggested",
        )
    )
    await session.flush()
    existing = (await session.scalars(select(PaperMark.quote).where(PaperMark.paper_id == paper_id))).all()
    reply = parse_marks(content, [c.text for c in job.passages], existing)
    output_id = uuid.uuid4()
    placed = await _place(session, paper_id, job, reply.marks, output_id)
    dropped = reply.dropped + len(reply.marks) - len(placed)
    output = LLMOutput(
        id=output_id, paper_id=paper_id, kind=OUTPUT_KIND, content=content,
        source_chunks=[c.id for c in job.prepared.sources], whole_paper=False, model=model,
        connection_name=connection_name, prompt_version=PROMPT_VERSION,
        check_result={"kept": len(placed), "dropped": dropped, "cut": job.cut},
    )  # fmt: skip
    session.add(output)
    await session.flush()
    session.add_all(placed)
    await session.commit()
    return SectionResult(placed, len(placed), dropped, job.cut)


async def list_marks(
    session: AsyncSession, paper_id: uuid.UUID
) -> tuple[list[PaperMark], list[tuple[uuid.UUID, bool]]]:
    """The paper's marks that aren't dropped, in reading order, and each section's (first chunk, cut) from its newest
    run. Raises NotFound."""
    await get_paper(session, paper_id)
    query = (
        select(PaperMark)
        .join(Chunk, Chunk.id == PaperMark.chunk_id)
        .where(PaperMark.paper_id == paper_id, PaperMark.state != "dropped")
        .order_by(Chunk.ordinal, PaperMark.created_at, PaperMark.id)
    )
    found = list((await session.scalars(query)).all())
    runs = (
        select(LLMOutput.source_chunks, LLMOutput.check_result)
        .where(LLMOutput.paper_id == paper_id, LLMOutput.kind == OUTPUT_KIND)
        .order_by(LLMOutput.created_at.desc(), LLMOutput.id)
    )
    newest: dict[uuid.UUID, bool] = {}
    for source_chunks, check in await session.execute(runs):
        # ponytail: a section's first passage is its first chunk (cut_to_budget always keeps the first).
        newest.setdefault(source_chunks[0], bool((check or {}).get("cut")))
    return found, list(newest.items())


async def decide(session: AsyncSession, mark_id: uuid.UUID, state: str | None, category: str | None) -> PaperMark:
    """Keeps or drops one mark, or recolours it (which keeps it too). Raises NotFound(mark_not_found),
    InvalidInput(nothing_to_change | one_change_at_a_time | bad_state | bad_category). Commits."""
    mark = await session.get(PaperMark, mark_id)
    if mark is None:
        raise NotFound("mark_not_found")
    if state is None and category is None:
        raise InvalidInput("nothing_to_change")
    if state is not None and category is not None:
        raise InvalidInput("one_change_at_a_time")
    if state is not None and state not in DECIDABLE:
        raise InvalidInput("bad_state")
    if category is not None and category not in CATEGORIES:
        raise InvalidInput("bad_category")
    if category is not None:
        mark.category, mark.recoloured, mark.state = category, True, "kept"
    else:
        mark.state = state
    mark.decided_at = func.now()
    await session.commit()
    await session.refresh(mark)
    return mark
