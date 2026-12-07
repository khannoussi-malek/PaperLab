"""The quiz (M80 §4): a question about one ticked section, on the ladder's step for how far the reader has got."""

import re
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chat.chat import Prepared, chunk_sources, cut_to_budget
from app.core.chat.chat_context import format_context
from app.core.notes.quiz_rules import LADDER, Step, ladder_step, parse_question
from app.core.papers import section_reads
from app.core.papers.papers import get_paper
from app.core.platform import prompts
from app.domain.errors import Conflict, InvalidInput
from app.models import Chunk, LLMOutput, PaperStatus, QuizRound
from app.providers.base import LLMError

QUESTION_PROMPT_VERSION = 1
QUESTION_OUTPUT_KIND = "quiz_question"
EARLIER_ROUNDS = 4  # the section's last answered rounds the next question is told about
REJECTED = "question_rejected"


def _load(version: int) -> tuple[str, str, dict[str, str]]:
    """The system prompt, the template and one instruction per ladder step, split on `<!-- name -->` lines."""
    system, *named = re.split(r"\n<!-- (\w+) -->\n", prompts.load("quiz_question", version).strip())
    parts = {name: part.strip() for name, part in zip(named[::2], named[1::2])}
    if sorted(parts) != sorted(("prompt", *LADDER)):
        raise RuntimeError(f"quiz_question.v{version}.md needs the parts prompt, {', '.join(LADDER)}")
    template = parts.pop("prompt")
    return system.strip(), template, parts


QUESTION_SYSTEM, QUESTION_TEMPLATE, STEP_TASKS = _load(QUESTION_PROMPT_VERSION)


@dataclass(frozen=True)
class PreparedQuestion:
    prepared: Prepared
    paper_id: uuid.UUID
    section_chunk_id: uuid.UUID
    step: Step
    cut: bool  # the section didn't fit the budget: only its first part was sent
    passages: list[str]


def first_question(content: str, passages: list[str]) -> str | None:
    """The first line of the reply that parse_question keeps, or None."""
    return next((q for line in content.splitlines() if (q := parse_question(line, passages))), None)


async def _answered_rounds(session: AsyncSession, paper_id: uuid.UUID, chunk_id: uuid.UUID) -> list[QuizRound]:
    """The section's rounds with an answer, oldest first. Skipped rounds don't count toward the ladder (D296)."""
    query = select(QuizRound).where(
        QuizRound.paper_id == paper_id, QuizRound.section_chunk_id == chunk_id, QuizRound.answer.is_not(None)
    )
    return list(await session.scalars(query.order_by(QuizRound.created_at, QuizRound.id)))


async def _earlier_text(session: AsyncSession, rounds: list[QuizRound]) -> str:
    """The last answered rounds, oldest first: each question, the reader's answer, the kept check lines (no quotes)."""
    lines: list[str] = []
    for round_ in rounds[-EARLIER_ROUNDS:]:
        question = await session.get(LLMOutput, round_.question_id)
        lines.append(f"Q: {question.question}\nReader's answer: {round_.answer}")
        if round_.check_id is not None:
            check = await session.get(LLMOutput, round_.check_id)
            found = (check.check_result or {}).get("lines", [])
            lines += [f"Check, {line['verdict']}: {line['text']}" for line in found]
    return "Earlier questions on this section, oldest first:\n" + "\n".join(lines) + "\n\n" if lines else ""


async def prepare_question(session: AsyncSession, paper_id: uuid.UUID, chunk_id: uuid.UUID) -> PreparedQuestion:
    """The passages, the ladder step and the earlier rounds a question reads (§4). The session stays open to commit.

    Raises NotFound; Conflict (needs_full_text | paper_not_ready | section_not_read | section_empty); InvalidInput
    (not_a_section_start | back_matter)."""
    paper = await get_paper(session, paper_id)
    if not paper.has_pdf:
        raise Conflict("needs_full_text")
    if paper.status != PaperStatus.READY:
        raise Conflict("paper_not_ready")
    section = await section_reads.section_for(session, paper_id, chunk_id)
    if chunk_id not in await section_reads.list_reads(session, paper_id):
        raise Conflict("section_not_read")
    every = await chunk_sources(session, Chunk.id.in_(section.chunk_ids))
    if not every:
        raise Conflict("section_empty")
    passages = cut_to_budget(every)
    answered = await _answered_rounds(session, paper_id, chunk_id)
    step = ladder_step(section.role, len(answered))
    prompt = QUESTION_TEMPLATE.format(
        step=STEP_TASKS[step],
        section=section.title or "untitled (the text before the first heading)",
        context=format_context(paper, passages),
        earlier=await _earlier_text(session, answered),
    )
    prepared = Prepared(
        sources=passages, system=QUESTION_SYSTEM, prompt=prompt, whole_paper=False,
        prompt_version=QUESTION_PROMPT_VERSION,
    )  # fmt: skip
    cut = len(passages) < len(every)
    return PreparedQuestion(prepared, paper_id, chunk_id, step, cut, [c.text for c in passages])


class QuestionLine:
    """The model's reply as one question line (D118): the raw text stays on the server in `raw`. A reply with no
    question ends the stream with LLMError, so stream_output sends the error and saves nothing (§4)."""

    def __init__(self, llm, passages: list[str]):
        self.llm, self.passages = llm, passages
        self.model, self.connection_name, self.host = llm.model, llm.connection_name, llm.host
        self.raw = ""

    async def stream(self, system: str, prompt: str):
        async for token in self.llm.stream(system, prompt):
            self.raw += token
        question = first_question(self.raw, self.passages)
        if question is None:
            raise LLMError(REJECTED)
        yield f"Question: {question}"


async def save_question(
    session: AsyncSession, q: PreparedQuestion, content: str, model: str, connection_name: str | None
) -> uuid.UUID:
    """Stores the raw reply, its question and a round on it; returns the round's id. Raises
    InvalidInput(question_rejected) when no line of the reply is a question, and saves nothing."""
    question = first_question(content, q.passages)
    if question is None:
        raise InvalidInput(REJECTED)
    output = LLMOutput(
        paper_id=q.paper_id,
        kind=QUESTION_OUTPUT_KIND,
        question=question,
        content=content,
        source_chunks=[s.id for s in q.prepared.sources],
        whole_paper=False,
        model=model,
        connection_name=connection_name,
        prompt_version=QUESTION_PROMPT_VERSION,
    )
    session.add(output)
    await session.flush()
    round_ = QuizRound(
        paper_id=q.paper_id, section_chunk_id=q.section_chunk_id, step=q.step, cut=q.cut, question_id=output.id
    )
    session.add(round_)
    await session.commit()
    return round_.id
