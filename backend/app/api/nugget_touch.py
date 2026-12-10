"""First pass: the reader's nuggets from other papers that this paper touches (M84 §2)."""

import uuid

from fastapi import APIRouter

from app.api.deps import SessionDep
from app.core.notes import nugget_touch
from app.schemas.nugget_touch import PaperTouchOut

router = APIRouter(tags=["nugget-touch"])


@router.get("/api/papers/{paper_id}/nugget-touches")
async def get_nugget_touches(paper_id: uuid.UUID, session: SessionDep) -> list[PaperTouchOut]:
    """Up to 3 of the reader's nuggets from other papers, closest first, each with this paper's closest page.
    404 unknown paper."""
    return [PaperTouchOut.model_validate(touch) for touch in await nugget_touch.nugget_touches(session, paper_id)]
