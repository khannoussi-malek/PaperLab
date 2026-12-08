"""The five Cs draft (M81 §6): the run's stream, the newest draft, and saving the kept lines as a note."""

import uuid
from collections.abc import AsyncIterable
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import stream_output
from app.api.deps import CheckLLMDep, SessionDep
from app.core.notes import five_cs_draft
from app.schemas.five_cs_draft import DraftLineOut, DraftMarkOut, DraftNoteIn, DraftOut
from app.schemas.notes import NoteOut

router = APIRouter(tags=["five Cs draft"])


async def prepare_draft_run(paper_id: uuid.UUID, session: SessionDep) -> five_cs_draft.PreparedDraft:
    """Runs before the stream starts: the prompt of the paper's kept marks. The paper's 404 and 409s come from it."""
    prep = await five_cs_draft.prepare_draft(session, paper_id)
    await session.commit()  # the model can take minutes, and must not hold a pooled connection meanwhile
    return prep


PreparedDep = Annotated[five_cs_draft.PreparedDraft, Depends(prepare_draft_run)]


@router.post(
    "/api/papers/{paper_id}/five-cs/draft", response_class=EventSourceResponse, responses=STREAM_RESPONSES,
)  # fmt: skip
async def run_draft(paper_id: uuid.UUID, llm: CheckLLMDep, prep: PreparedDep) -> AsyncIterable[ServerSentEvent]:
    """A draft of the five Cs from the paper's kept marks: kept lines streamed as tokens, then done. Checked before
    streaming, in order: 404 model_not_found / 409 no_model / 409 remote_model_needs_confirm, 404 paper,
    409 paper_not_ready, 409 no_kept_marks (fewer than 3 kept marks). A reply with no kept line still saves its
    output."""
    lines = five_cs_draft.DraftLines(llm, prep)

    async def save(session: AsyncSession, _content: str) -> uuid.UUID:
        return await five_cs_draft.save_draft(session, prep, lines, llm.model, llm.connection_name)

    async for event in stream_output(prep.prepared, lines, save, "five Cs draft", "five Cs draft", f"paper {paper_id}"):
        yield event


@router.get("/api/papers/{paper_id}/five-cs/draft")
async def get_draft(paper_id: uuid.UUID, session: SessionDep) -> DraftOut | None:
    """The paper's newest draft, or null. 404: unknown paper."""
    view = await five_cs_draft.latest_draft(session, paper_id)
    if view is None:
        return None
    lines = [
        DraftLineOut(c=line.c, text=line.text, marks=[DraftMarkOut(id=i, k=k) for i, k in line.marks])
        for line in view.lines
    ]
    return DraftOut(
        output_id=view.output_id, created_at=view.created_at, n_marks=view.n_marks, stale=view.stale, lines=lines
    )


@router.post("/api/papers/{paper_id}/five-cs/draft/{output_id}/note", status_code=201)
async def save_note(paper_id: uuid.UUID, output_id: uuid.UUID, payload: DraftNoteIn, session: SessionDep) -> NoteOut:
    """One five_cs note from the kept lines of a draft. 404 draft_not_found; 422 nothing_kept, bad_keep;
    409 draft_stale when a cited mark of a kept line is gone or no longer kept."""
    return await five_cs_draft.save_draft_note(session, paper_id, output_id, payload.keep)
