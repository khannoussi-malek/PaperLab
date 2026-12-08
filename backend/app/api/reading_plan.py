"""The pass-2 reading plan (M81 §5): the background run, the plan's items, one act per item (D305)."""

import uuid
from collections.abc import AsyncIterable
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import stream_output
from app.api.deps import CheckLLMDep, SessionDep
from app.core.papers import background, reading_plan
from app.models import ExternalRef, ReadingPlanItem
from app.schemas.reading_plan import PlanItemOut, PlanOut, PlanPatch, PlanRef, QuestionIn

router = APIRouter(tags=["reading plan"])
PreparedRun = tuple[background.PreparedBackground, list[str]]


async def prepare_background_run(paper_id: uuid.UUID, session: SessionDep) -> PreparedRun:
    """Runs before the stream starts, as quiz's question does: the prompt, then the texts a re-run keeps. The paper's
    404 and 409s come from prepare_background."""
    prep = await background.prepare_background(session, paper_id)
    existing = await background.existing_texts(session, paper_id)
    await session.commit()  # the model can take minutes, and must not hold a pooled connection meanwhile
    return prep, existing


RunPreparedDep = Annotated[PreparedRun, Depends(prepare_background_run)]


@router.post(
    "/api/papers/{paper_id}/background/run", response_class=EventSourceResponse, responses=STREAM_RESPONSES,
)  # fmt: skip
async def run_background(paper_id: uuid.UUID, llm: CheckLLMDep, run: RunPreparedDep) -> AsyncIterable[ServerSentEvent]:
    """What this paper assumes: kept lines streamed as tokens, then done. A re-run replaces the suggested and unmarked
    items and keeps the rest. Checked before streaming, in order: 404 model_not_found / 409 no_model /
    409 remote_model_needs_confirm, 404 paper, 409 needs_full_text, 409 paper_not_ready. A reply with no kept line
    still saves its output."""
    prep, existing = run
    lines = background.BackgroundLines(llm, prep, existing)

    async def save(session: AsyncSession, _content: str) -> uuid.UUID:
        return await background.save_background(session, prep, lines, llm.model, llm.connection_name)

    log_for = f"paper {paper_id}"
    async for event in stream_output(prep.prepared, lines, save, "background list", "background", log_for):
        yield event


def _ref_out(ref: ExternalRef | None) -> PlanRef | None:
    if ref is None:
        return None
    first_author = (ref.authors[0].strip() if ref.authors else "") or None
    return PlanRef(
        id=ref.id, title=ref.title, year=ref.year, first_author=first_author, library_paper_id=ref.imported_as
    )


def _item_out(item: ReadingPlanItem, ref: ExternalRef | None) -> PlanItemOut:
    return PlanItemOut(
        id=item.id, paper_id=item.paper_id, kind=item.kind, text=item.text, provenance=item.provenance,
        state=item.state, mark=item.mark, done=item.done_at is not None, ref=_ref_out(ref), created_at=item.created_at,
    )  # fmt: skip


@router.get("/api/papers/{paper_id}/plan")
async def get_plan(paper_id: uuid.UUID, session: SessionDep) -> PlanOut:
    """The paper's plan items, background first. 404: unknown paper."""
    pairs, has_references = await reading_plan.list_plan(session, paper_id)
    return PlanOut(items=[_item_out(item, ref) for item, ref in pairs], has_references=has_references)


@router.post("/api/papers/{paper_id}/plan/questions", status_code=201)
async def add_plan_question(paper_id: uuid.UUID, payload: QuestionIn, session: SessionDep) -> PlanItemOut:
    """A question the reader writes, kept. 404 unknown paper; 422 empty_question, question_too_long, not_a_question."""
    return _item_out(await reading_plan.add_question(session, paper_id, payload.text), None)


@router.patch("/api/plan/{item_id}")
async def patch_plan_item(item_id: uuid.UUID, payload: PlanPatch, session: SessionDep) -> PlanItemOut:
    """One act on an item: a mark, a keep, an edit or a done tick. 404 unknown item; 422 nothing_to_change,
    mark_on_question, bad_state, or the text codes."""
    item = await reading_plan.patch_item(session, item_id, payload.model_dump(exclude_none=True))
    ref = await session.get(ExternalRef, item.ref_id) if item.ref_id else None
    return _item_out(item, ref)


@router.delete("/api/plan/{item_id}", status_code=204)
async def delete_plan_item(item_id: uuid.UUID, session: SessionDep) -> None:
    """Deletes one item. 404 unknown item."""
    await reading_plan.delete_item(session, item_id)
