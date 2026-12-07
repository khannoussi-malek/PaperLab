"""The quiz (M80 §4-§7): asking a question about a ticked section, streamed as one question line."""

import uuid
from collections.abc import AsyncIterable
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import stream_output
from app.api.deps import CheckLLMDep, SessionDep
from app.core.notes import quiz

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
