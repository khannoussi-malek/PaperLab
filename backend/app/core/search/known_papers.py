"""Known-paper check: how many of the papers the owner put in the workspace themselves its results include. Systematic
reviews test a query on papers it must find; the workspace's own papers are such a list, with nothing to fill in.
Papers imported from the results don't count: finding those proves nothing."""

import uuid

from sqlalchemy import exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.papers.openalex_fields import short_id
from app.core.search.candidates import normal_title
from app.domain.errors import NotFound
from app.models import Paper, workspace_papers
from app.models.references import ExternalRef
from app.models.workspace import Workspace
from app.models.workspace_search import WorkspaceSearchHit

Hit = WorkspaceSearchHit


async def _own_papers(session: AsyncSession, workspace_id: uuid.UUID) -> list:
    came_from_results = exists().where(
        Hit.workspace_id == workspace_id,
        Hit.paper_id == Paper.id,
        Hit.first_seen_at < workspace_papers.c.added_at,
    )
    return list(
        await session.execute(
            select(Paper.id, Paper.title, Paper.doi, Paper.openalex_id)
            .join(workspace_papers, workspace_papers.c.paper_id == Paper.id)
            .where(workspace_papers.c.workspace_id == workspace_id, ~came_from_results)
            .order_by(Paper.title)
        )
    )


async def known_papers(session: AsyncSession, workspace_id: uuid.UUID) -> dict:
    if await session.get(Workspace, workspace_id) is None:
        raise NotFound(f"workspace {workspace_id} not found")
    papers = await _own_papers(session, workspace_id)

    async def in_results(column, values: set, *, of_ref: bool = False) -> set:
        """Which of the values the workspace's results hold. One query per identifier: each can use its own index,
        where an OR over all four compared every paper with every one of 276,000 results."""
        query = select(column).where(Hit.workspace_id == workspace_id, column.in_(values))
        if of_ref:
            query = query.join_from(ExternalRef, Hit, Hit.external_ref_id == ExternalRef.id)
        return set(await session.scalars(query)) if values else set()

    ids = await in_results(Hit.paper_id, {p.id for p in papers})
    titles = await in_results(Hit.normalized_title, {normal_title(p.title or "") for p in papers} - {""})
    dois = await in_results(func.lower(ExternalRef.doi), {p.doi.lower() for p in papers if p.doi}, of_ref=True)
    works = await in_results(
        ExternalRef.external_ids["openalex"].astext,
        {short_id(p.openalex_id) for p in papers if p.openalex_id},
        of_ref=True,
    )
    missed = [
        {"id": p.id, "title": p.title or "Untitled"}
        for p in papers
        if p.id not in ids
        and normal_title(p.title or "") not in titles
        and (p.doi or "").lower() not in dois
        and short_id(p.openalex_id) not in works
    ]
    return {"total": len(papers), "found": len(papers) - len(missed), "missed": missed}
