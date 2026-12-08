"""The links the owner draws between two papers (P6, D110). The graph payload carries them, so there is no list
route: these three only write."""

import uuid

from fastapi import APIRouter

from app.api.deps import SessionDep
from app.core.papers import paper_links
from app.domain.errors import InvalidInput
from app.schemas.graph import LinkIn, LinkOut, LinkUpdate

router = APIRouter(tags=["links"])
NOTHING_TO_CHANGE = "Send a label, a kind, or both."


@router.post("/api/links", status_code=201)
async def create_link(payload: LinkIn, session: SessionDep) -> LinkOut:
    """404 an unknown paper, 409 a pair already linked, 422 a bad label or the same paper twice."""
    return await paper_links.create(session, payload.from_paper, payload.to_paper, payload.label)


@router.patch("/api/links/{link_id}")
async def rename_link(link_id: uuid.UUID, payload: LinkUpdate, session: SessionDep) -> LinkOut:
    """The label, the kind, or both; the pair and its direction stay as drawn. 404 gone, 422 a bad label, a bad kind
    or nothing to change."""
    if not payload.model_fields_set:
        raise InvalidInput(NOTHING_TO_CHANGE)
    link = await paper_links.get(session, link_id)
    if "label" in payload.model_fields_set:
        link = await paper_links.set_label(session, link_id, payload.label or "")
    if "kind" in payload.model_fields_set:
        link = await paper_links.set_kind(session, link_id, payload.kind)
    return link


@router.delete("/api/links/{link_id}", status_code=204)
async def delete_link(link_id: uuid.UUID, session: SessionDep) -> None:
    """404 gone."""
    await paper_links.remove(session, link_id)
