"""The nuggets draft (M83 §1): the run's stream, the newest draft, and keeping or dropping one line."""

import uuid
from collections.abc import AsyncIterable
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import stream_output
from app.api.deps import CheckLLMDep, SessionDep
from app.core.notes import nuggets
from app.schemas.notes import NoteOut
from app.schemas.nuggets import NuggetDraftOut, NuggetLineOut, NuggetMarkOut

router = APIRouter(tags=["nuggets"])


async def prepare_nuggets_run(paper_id: uuid.UUID, session: SessionDep) -> nuggets.PreparedNuggets:
    """Runs before the stream starts: the prompt of the paper's kept marks. The paper's 404 and 409s come from it."""
    prep = await nuggets.prepare_nuggets(session, paper_id)
    await session.commit()  # the model can take minutes, and must not hold a pooled connection meanwhile
    return prep


PreparedDep = Annotated[nuggets.PreparedNuggets, Depends(prepare_nuggets_run)]


@router.post(
    "/api/papers/{paper_id}/nuggets/draft", response_class=EventSourceResponse, responses=STREAM_RESPONSES,
)  # fmt: skip
async def run_nuggets(paper_id: uuid.UUID, llm: CheckLLMDep, prep: PreparedDep) -> AsyncIterable[ServerSentEvent]:
    """Nuggets suggested from the paper's kept marks: kept lines streamed as tokens, then done. Checked before
    streaming, in order: 404 model_not_found / 409 no_model / 409 remote_model_needs_confirm, 404 paper,
    409 paper_not_ready, 409 no_kept_marks (fewer than 3 kept marks). A reply with no kept line still saves its
    output."""
    lines = nuggets.NuggetLines(llm, prep)

    async def save(session: AsyncSession, _content: str) -> uuid.UUID:
        return await nuggets.save_nuggets(session, prep, lines, llm.model, llm.connection_name)

    async for event in stream_output(prep.prepared, lines, save, "nuggets", "nuggets", f"paper {paper_id}"):
        yield event


@router.get("/api/papers/{paper_id}/nuggets/draft")
async def get_nuggets(paper_id: uuid.UUID, session: SessionDep) -> NuggetDraftOut | None:
    """The paper's newest nuggets draft, or null. 404: unknown paper."""
    view = await nuggets.latest_nuggets(session, paper_id)
    if view is None:
        return None
    lines = [
        NuggetLineOut(
            index=line.index,
            type=line.type,
            text=line.text,
            state=line.state,
            note_id=line.note_id,
            marks=[NuggetMarkOut(id=m.id, k=m.k, quote=m.quote, page=m.page, kept=m.kept) for m in line.marks],
        )  # fmt: skip
        for line in view.lines
    ]
    return NuggetDraftOut(
        output_id=view.output_id, created_at=view.created_at, n_marks=view.n_marks, stale=view.stale, lines=lines
    )


@router.post("/api/papers/{paper_id}/nuggets/draft/{output_id}/lines/{index}/keep", status_code=201)
async def keep_nugget(paper_id: uuid.UUID, output_id: uuid.UUID, index: int, session: SessionDep) -> NoteOut:
    """Line `index` kept as one nugget note; keeping it again returns the same note. 404 draft_not_found,
    line_not_found; 409 draft_stale when a cited mark is no longer kept."""
    return await nuggets.keep_nugget(session, paper_id, output_id, index)


@router.post("/api/papers/{paper_id}/nuggets/draft/{output_id}/lines/{index}/drop", status_code=204)
async def drop_nugget(paper_id: uuid.UUID, output_id: uuid.UUID, index: int, session: SessionDep) -> Response:
    """Line `index` hidden for good. 404 draft_not_found, line_not_found; 409 line_kept."""
    await nuggets.drop_nugget(session, paper_id, output_id, index)
    return Response(status_code=204)
