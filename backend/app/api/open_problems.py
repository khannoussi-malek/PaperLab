"""The open-problems draft (M83 §3): the run's stream, the newest draft, and keeping or dropping one line."""

import uuid
from collections.abc import AsyncIterable
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import stream_output
from app.api.deps import CheckLLMDep, SessionDep
from app.core.notes import open_problems
from app.schemas.notes import NoteOut
from app.schemas.open_problems import ProblemCiteOut, ProblemLineOut, ProblemsDraftOut

router = APIRouter(tags=["open-problems"])


async def prepare_problems_run(paper_id: uuid.UUID, session: SessionDep) -> open_problems.PreparedProblems:
    """Runs before the stream starts: the prompt of the paper's inputs. The paper's 404 and 409s come from it."""
    prep = await open_problems.prepare_problems(session, paper_id)
    await session.commit()  # the model can take minutes, and must not hold a pooled connection meanwhile
    return prep


PreparedDep = Annotated[open_problems.PreparedProblems, Depends(prepare_problems_run)]


@router.post(
    "/api/papers/{paper_id}/open-problems/draft", response_class=EventSourceResponse, responses=STREAM_RESPONSES,
)  # fmt: skip
async def run_problems(paper_id: uuid.UUID, llm: CheckLLMDep, prep: PreparedDep) -> AsyncIterable[ServerSentEvent]:
    """Open problems drafted from the reader's nuggets, assumption marks, rebuild check and contradicting links: kept
    lines streamed as tokens, then done. Checked before streaming, in order: 404 model_not_found / 409 no_model /
    409 remote_model_needs_confirm, 404 paper, 409 paper_not_ready, 409 nothing_to_draft (no kept nugget and no Not
    challenged or Missing line). A reply with no kept line still saves its output."""
    lines = open_problems.ProblemLines(llm, prep)

    async def save(session: AsyncSession, _content: str) -> uuid.UUID:
        return await open_problems.save_problems(session, prep, lines, llm.model, llm.connection_name)

    async for event in stream_output(prep.prepared, lines, save, "open problems", "open problems", f"paper {paper_id}"):
        yield event


@router.get("/api/papers/{paper_id}/open-problems/draft")
async def get_problems(paper_id: uuid.UUID, session: SessionDep) -> ProblemsDraftOut | None:
    """The paper's newest open-problems draft, or null. 404: unknown paper."""
    view = await open_problems.latest_problems(session, paper_id)
    if view is None:
        return None
    lines = [
        ProblemLineOut(
            index=line.index,
            text=line.text,
            state=line.state,
            note_id=line.note_id,
            cites=[ProblemCiteOut(tag=tag, text=text) for tag, text in line.cites],
        )  # fmt: skip
        for line in view.lines
    ]
    return ProblemsDraftOut(output_id=view.output_id, created_at=view.created_at, lines=lines)


@router.post("/api/papers/{paper_id}/open-problems/draft/{output_id}/lines/{index}/keep", status_code=201)
async def keep_problem(paper_id: uuid.UUID, output_id: uuid.UUID, index: int, session: SessionDep) -> NoteOut:
    """Line `index` kept as one future_work note; keeping it again returns the same note. 404 draft_not_found,
    line_not_found."""
    return await open_problems.keep_problem(session, paper_id, output_id, index)


@router.post("/api/papers/{paper_id}/open-problems/draft/{output_id}/lines/{index}/drop", status_code=204)
async def drop_problem(paper_id: uuid.UUID, output_id: uuid.UUID, index: int, session: SessionDep) -> Response:
    """Line `index` hidden for good. 404 draft_not_found, line_not_found; 409 line_kept."""
    await open_problems.drop_problem(session, paper_id, output_id, index)
    return Response(status_code=204)
