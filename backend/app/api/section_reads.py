"""The reader's section read marks (M80 §2): GET the ticked sections, PUT a tick, DELETE an untick."""

import uuid

from fastapi import APIRouter, Response

from app.api.deps import SessionDep
from app.core.papers import section_reads
from app.schemas.quiz import SectionReadsOut

router = APIRouter(prefix="/api/papers", tags=["section-reads"])


@router.get("/{paper_id}/section-reads")
async def get_section_reads(paper_id: uuid.UUID, session: SessionDep) -> SectionReadsOut:
    """The ticked sections, by first chunk. 404 for an unknown paper."""
    marked = await section_reads.list_reads(session, paper_id)
    return SectionReadsOut(chunk_ids=sorted(marked))


@router.put("/{paper_id}/section-reads/{chunk_id}", status_code=204)
async def tick_section(paper_id: uuid.UUID, chunk_id: uuid.UUID, session: SessionDep) -> Response:
    """Ticks a section (idempotent). 422 not_a_section_start or back_matter; 404 for an unknown paper."""
    await section_reads.set_read(session, paper_id, chunk_id, True)
    return Response(status_code=204)


@router.delete("/{paper_id}/section-reads/{chunk_id}", status_code=204)
async def untick_section(paper_id: uuid.UUID, chunk_id: uuid.UUID, session: SessionDep) -> Response:
    """Unticks a section (idempotent). The same 422s and 404 as PUT."""
    await section_reads.set_read(session, paper_id, chunk_id, False)
    return Response(status_code=204)
