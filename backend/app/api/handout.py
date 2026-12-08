"""The one-page handout (M83 §4): a markdown download, built without a model."""

import uuid

from fastapi import APIRouter, Response

from app.api.deps import SessionDep
from app.core.notes import handout

router = APIRouter(tags=["handout"])


@router.get("/api/papers/{paper_id}/handout.md", response_class=Response)
async def get_handout(paper_id: uuid.UUID, session: SessionDep) -> Response:
    """The paper's summary, nuggets, typed links and open problems as `<citekey>-handout.md`. 404 unknown paper;
    409 nothing_to_hand_out."""
    built = await handout.build_handout(session, paper_id)
    disposition = f'attachment; filename="{built.filename}"'
    return Response(
        built.markdown, media_type="text/markdown; charset=utf-8", headers={"Content-Disposition": disposition}
    )
