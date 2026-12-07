"""The quiz (M80 §4-§7): asking a question about a ticked section, streamed as one question line."""

import uuid
from collections.abc import AsyncIterable
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import stream_output
from app.api.deps import CheckLLMDep, QuizAnswerLLMDep, SessionDep
from app.core.notes import quiz, quiz_notes
from app.schemas.notes import NoteOut
from app.schemas.quiz import QuizAnswerRequest, QuizOut

router = APIRouter(tags=["quiz"])


async def prepare_question(paper_id: uuid.UUID, chunk_id: uuid.UUID, session: SessionDep) -> quiz.PreparedQuestion:
    """Runs before the stream starts, as checks' does: once an SSE response has begun, an exception only drops it."""
    question = await quiz.prepare_question(session, paper_id, chunk_id)
    await session.commit()  # the model can take minutes, and must not hold a pooled connection meanwhile
    return question


QuestionPreparedDep = Annotated[quiz.PreparedQuestion, Depends(prepare_question)]


@router.post(
    "/api/papers/{paper_id}/quiz/sections/{chunk_id}/rounds", response_class=EventSourceResponse,
    responses=STREAM_RESPONSES,
)  # fmt: skip
async def ask_question(
    paper_id: uuid.UUID, chunk_id: uuid.UUID, llm: CheckLLMDep, question: QuestionPreparedDep
) -> AsyncIterable[ServerSentEvent]:
    """A question about the section, streamed as one line. The done event's output_id is the round's id.
    Checked before streaming, in order: 404 model_not_found / 409 no_model / 409 remote_model_needs_confirm, 404 paper,
    409 needs_full_text, 409 paper_not_ready, 422 not_a_section_start, 422 back_matter, 409 section_not_read,
    409 section_empty. A reply with no question ends in the error question_rejected, and nothing is saved."""
    line = quiz.QuestionLine(llm, question.passages)

    async def save(session: AsyncSession, _content: str) -> uuid.UUID:
        return await quiz.save_question(session, question, line.raw, llm.model, llm.connection_name)

    async for event in stream_output(question.prepared, line, save, "question", "quiz question", f"section {chunk_id}"):
        yield event


async def prepare_answer(
    round_id: uuid.UUID, payload: QuizAnswerRequest, session: SessionDep
) -> quiz.PreparedQuizCheck:
    """Stores the answer (or re-reads the stored one) before the stream starts: a failed check loses only the check."""
    round_ = await quiz.record_answer(session, round_id, payload.answer, payload.retry)
    check = await quiz.prepare_answer_check(session, round_)
    await session.commit()
    return check


AnswerPreparedDep = Annotated[quiz.PreparedQuizCheck, Depends(prepare_answer)]


@router.post(
    "/api/quiz/rounds/{round_id}/answer", response_class=EventSourceResponse, responses=STREAM_RESPONSES,
)  # fmt: skip
async def answer_round(
    round_id: uuid.UUID, payload: QuizAnswerRequest, llm: QuizAnswerLLMDep, check: AnswerPreparedDep
) -> AsyncIterable[ServerSentEvent]:
    """Stores the reader's answer, then checks it: kept lines stream as tokens, and done's output_id is the check's.
    Checked before streaming: 409 no_model / 409 remote_model_needs_confirm, 404 round, 422 empty_answer, 422
    answer_too_long, 409 already_answered, 409 section_not_read. An answer stays stored when its check fails."""
    kept = quiz.QuizKeptLines(llm, check.passages, check.cut)

    async def save(session: AsyncSession, _content: str) -> uuid.UUID:
        return await quiz.save_quiz_check(session, check, kept.raw, llm.model, llm.connection_name)

    async for event in stream_output(check.prepared, kept, save, "check", "quiz check", f"round {round_id}"):
        yield event


@router.get("/api/papers/{paper_id}/quiz")
async def get_quiz(paper_id: uuid.UUID, session: SessionDep) -> QuizOut:
    """The paper's rounds by section, in reading order. Raw model text never leaves the server. 404: unknown paper."""
    return QuizOut(sections=await quiz_notes.list_quiz(session, paper_id))


@router.post("/api/papers/{paper_id}/quiz/sections/{chunk_id}/note", status_code=201)
async def save_section_note(paper_id: uuid.UUID, chunk_id: uuid.UUID, session: SessionDep) -> NoteOut:
    """The section's answered rounds not saved yet, as one Q&A note. 409 nothing_to_save; 404 for an unknown paper."""
    return await quiz_notes.save_section_note(session, paper_id, chunk_id)
