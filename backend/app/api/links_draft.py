"""The typed-links draft (M83 §2): the papers to compare with, the run's stream, the newest draft, keeping or dropping
one line, and the paper's typed links."""

import uuid
from collections.abc import AsyncIterable
from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.chat import STREAM_RESPONSES
from app.api.chat_stream import stream_output
from app.api.deps import CheckLLMDep, SessionDep
from app.core.papers import links_draft
from app.schemas.graph import LinkOut
from app.schemas.links_draft import LinkCandidateOut, LinkLineOut, LinksDraftOut, TypedLinkOut

router = APIRouter(tags=["links-draft"])


@router.get("/api/papers/{paper_id}/links/candidates")
async def link_candidates(paper_id: uuid.UUID, session: SessionDep) -> list[LinkCandidateOut]:
    """Papers this one can be compared with: linked ones first, then ones sharing a workspace; ready only, at most
    20. 404: unknown paper."""
    return [LinkCandidateOut(**asdict(c)) for c in await links_draft.candidates(session, paper_id)]


async def prepare_links_run(paper_id: uuid.UUID, other_id: uuid.UUID, session: SessionDep) -> links_draft.PreparedLinks:
    """Runs before the stream starts: both papers' passages. Their 404, 409 and 422 come from it."""
    prep = await links_draft.prepare_links(session, paper_id, other_id)
    await session.commit()  # the model can take minutes, and must not hold a pooled connection meanwhile
    return prep


PreparedDep = Annotated[links_draft.PreparedLinks, Depends(prepare_links_run)]


@router.post(
    "/api/papers/{paper_id}/links/draft/{other_id}", response_class=EventSourceResponse, responses=STREAM_RESPONSES,
)  # fmt: skip
async def run_links(
    paper_id: uuid.UUID, other_id: uuid.UUID, llm: CheckLLMDep, prep: PreparedDep
) -> AsyncIterable[ServerSentEvent]:
    """Typed links between this paper and another: kept lines streamed as tokens, then done. Checked before
    streaming, in order: 404 model_not_found / 409 no_model / 409 remote_model_needs_confirm, 422 same_paper,
    404 either paper, 409 paper_not_ready. A reply with no kept line still saves its output."""
    lines = links_draft.LinkLines(llm, prep)

    async def save(session: AsyncSession, _content: str) -> uuid.UUID:
        return await links_draft.save_links(session, prep, lines, llm.model, llm.connection_name)

    async for event in stream_output(prep.prepared, lines, save, "links", "links", f"paper {paper_id}"):
        yield event


@router.get("/api/papers/{paper_id}/links/draft")
async def get_links_draft(paper_id: uuid.UUID, session: SessionDep) -> LinksDraftOut | None:
    """The paper's newest links draft, or null. 404: unknown paper."""
    view = await links_draft.latest_links(session, paper_id)
    if view is None:
        return None
    return LinksDraftOut(
        output_id=view.output_id, created_at=view.created_at, other_id=view.other_id, other_title=view.other_title,
        lines=[LinkLineOut(**asdict(line)) for line in view.lines],
    )  # fmt: skip


@router.post("/api/papers/{paper_id}/links/draft/{output_id}/lines/{index}/keep", status_code=201)
async def keep_link(paper_id: uuid.UUID, output_id: uuid.UUID, index: int, session: SessionDep) -> LinkOut:
    """Line `index` kept as the pair's typed link; keeping it again returns the same link. 404 draft_not_found,
    line_not_found, or the other paper; 410 the other paper was merged; 409 paper_not_ready, link_exists (the pair
    already has a typed link)."""
    return await links_draft.keep_link(session, paper_id, output_id, index)


@router.post("/api/papers/{paper_id}/links/draft/{output_id}/lines/{index}/drop", status_code=204)
async def drop_link(paper_id: uuid.UUID, output_id: uuid.UUID, index: int, session: SessionDep) -> Response:
    """Line `index` hidden for good. 404 draft_not_found, line_not_found; 409 line_kept."""
    await links_draft.drop_link(session, paper_id, output_id, index)
    return Response(status_code=204)


@router.get("/api/papers/{paper_id}/links/typed")
async def typed_links(paper_id: uuid.UUID, session: SessionDep) -> list[TypedLinkOut]:
    """This paper's typed links, newest first, each told from this paper's side. 404: unknown paper."""
    return [TypedLinkOut(**asdict(view)) for view in await links_draft.typed_links(session, paper_id)]
