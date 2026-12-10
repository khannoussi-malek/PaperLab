"""Third pass: how the reader checked the AI on this paper (M87, T11)."""

import uuid

from fastapi import APIRouter

from app.api.deps import SessionDep
from app.core.papers import reading_tally
from app.schemas.reading_tally import ReadingTallyOut

router = APIRouter(tags=["reading-tally"])


@router.get("/api/papers/{paper_id}/reading-tally")
async def get_reading_tally(paper_id: uuid.UUID, session: SessionDep) -> ReadingTallyOut:
    """Quiz questions and checks, highlight decisions and dropped draft lines on this paper. 404 unknown paper."""
    return ReadingTallyOut.model_validate(await reading_tally.tally(session, paper_id))
