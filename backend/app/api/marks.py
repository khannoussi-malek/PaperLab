"""The pass-1 marks (M81 §2): a streamed run over a paper's sections, the paper's marks, and the reader's decision on
one mark at a time."""

import logging
import time
import uuid
from collections.abc import AsyncIterable
from contextlib import aclosing
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.sse import EventSourceResponse, ServerSentEvent

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import error_event
from app.api.deps import CheckLLMDep, SessionDep
from app.core.papers import marks
from app.db import SessionLocal
from app.domain.errors import Conflict
from app.providers.base import LLM, LLMError, LLMUnavailable
from app.schemas.marks import MarkDoneEvent, MarkOut, MarkPatch, MarkProgressEvent, MarkSection, MarksOut

logger = logging.getLogger(__name__)
router = APIRouter(tags=["marks"])
# ponytail: a single-process lock; a DB flag if the API ever runs several workers. A run's start time, so a lock whose
# stream never began (the client left between the checks and the first event) frees itself after RUN_STALE_SECONDS.
_running: dict[uuid.UUID, float] = {}
RUN_STALE_SECONDS = 3_600


async def prepare_marks_run(paper_id: uuid.UUID, session: SessionDep) -> list[marks.SectionJob]:
    """Runs before the stream starts, after the model is checked: the paper's 404 and 409s, then 409 already_running.
    The paper stays locked until the stream ends or the client goes away."""
    jobs = await marks.prepare_run(session, paper_id)
    await session.commit()  # the run takes minutes, and must not hold a pooled connection meanwhile
    started = _running.get(paper_id)
    if started is not None and time.monotonic() - started < RUN_STALE_SECONDS:
        raise Conflict("already_running")
    _running[paper_id] = time.monotonic()
    return jobs


RunPreparedDep = Annotated[list[marks.SectionJob], Depends(prepare_marks_run)]


@router.post(
    "/api/papers/{paper_id}/marks/run", response_class=EventSourceResponse, responses=STREAM_RESPONSES,
)  # fmt: skip
async def run_marks(paper_id: uuid.UUID, llm: CheckLLMDep, jobs: RunPreparedDep) -> AsyncIterable[ServerSentEvent]:
    """Suggests marks section by section, streamed as progress and mark events, then done {kept, dropped}.
    Checked before streaming, in order: 404 model_not_found / 409 no_model / 409 remote_model_needs_confirm, 404 paper,
    409 needs_full_text, 409 paper_not_ready, 409 no_sections, 409 already_running. A model error sends error and stops;
    the sections already saved stay."""
    async with aclosing(run_events(paper_id, jobs, llm)) as events:
        async for event in events:
            yield event


async def run_events(paper_id: uuid.UUID, jobs: list[marks.SectionJob], llm: LLM) -> AsyncIterable[ServerSentEvent]:
    """The run's events. The reply is read whole, not forwarded, and each section is saved in a fresh session before
    its events go out. The paper's lock is released when this ends, however it ends."""
    started = _running.get(paper_id)  # this run's lock: a stale takeover's lock is not ours to free
    try:
        kept = dropped = 0
        for done, job in enumerate(jobs, start=1):
            try:
                content = "".join([text async for text in llm.stream(job.prepared.system, job.prepared.prompt)])
            except (LLMUnavailable, LLMError) as exc:
                logger.warning("marks run on %s (%s) failed: %s", llm.connection_name, llm.host, exc)
                yield error_event(str(exc))
                return
            async with SessionLocal() as session:
                result = await marks.save_section(session, paper_id, job, content, llm.model, llm.connection_name)
            kept, dropped = kept + result.kept, dropped + result.dropped
            progress = MarkProgressEvent(
                done=done, total=len(jobs), section_chunk_id=job.section.first_chunk_id, cut=job.cut
            )
            yield ServerSentEvent(event="progress", data=progress)
            for mark in result.marks:
                yield ServerSentEvent(event="mark", data=MarkOut.model_validate(mark))
        yield ServerSentEvent(event="done", data=MarkDoneEvent(kept=kept, dropped=dropped))
    except Exception:  # a PDF or database failure: say so, rather than end the stream without a reason
        logger.exception("marks run on paper %s failed", paper_id)
        yield error_event("Marking failed on this paper. Try again.")
    finally:
        if _running.get(paper_id) == started:
            _running.pop(paper_id, None)


@router.get("/api/papers/{paper_id}/marks")
async def list_paper_marks(paper_id: uuid.UUID, session: SessionDep) -> MarksOut:
    """The paper's marks that aren't dropped, in reading order, and each section's cut flag. 404: unknown paper."""
    found, sections = await marks.list_marks(session, paper_id)
    return MarksOut(
        marks=[MarkOut.model_validate(mark) for mark in found],
        sections=[MarkSection(chunk_id=chunk_id, cut=cut) for chunk_id, cut in sections],
    )


@router.patch("/api/marks/{mark_id}")
async def decide_mark(mark_id: uuid.UUID, payload: MarkPatch, session: SessionDep) -> MarkOut:
    """Keeps, drops or recolours one mark (a recolour keeps it). 404: unknown mark. 422: a state or category outside
    the set."""
    return MarkOut.model_validate(await marks.decide(session, mark_id, payload.state, payload.category))
