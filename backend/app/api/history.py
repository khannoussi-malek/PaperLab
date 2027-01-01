"""The history of a paper or of a search result (M42.1 Task 8): newest first, nothing that could sign or unlock."""

import uuid
from dataclasses import asdict

from fastapi import APIRouter

from app.api.deps import SessionDep
from app.core.history import timeline
from app.schemas.history import HistoryItemOut

router = APIRouter(tags=["history"])


@router.get("/api/papers/{paper_id}/history")
async def paper_history(paper_id: uuid.UUID, session: SessionDep) -> list[HistoryItemOut]:
    return [HistoryItemOut(**asdict(item)) for item in await timeline.of_paper(session, paper_id)]


@router.get("/api/workspaces/{workspace_id}/search/hits/{hit_id}/history")
async def hit_history(workspace_id: uuid.UUID, hit_id: uuid.UUID, session: SessionDep) -> list[HistoryItemOut]:
    return [HistoryItemOut(**asdict(item)) for item in await timeline.of_hit(session, workspace_id, hit_id)]
