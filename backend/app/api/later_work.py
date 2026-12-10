"""Third pass: later works citing this paper that come close to the reader's open problems on it (M88)."""

import uuid

from fastapi import APIRouter

from app.api.deps import SessionDep
from app.core.notes import later_work
from app.schemas.later_work import LaterWorkOut

router = APIRouter(tags=["later-work"])


@router.get("/api/papers/{paper_id}/later-work")
async def get_later_work(paper_id: uuid.UUID, session: SessionDep) -> list[LaterWorkOut]:
    """Up to 5 of the reader's open problems on this paper, each with up to 2 close citing works. 404 unknown paper."""
    return [LaterWorkOut.model_validate(item) for item in await later_work.later_work(session, paper_id)]
