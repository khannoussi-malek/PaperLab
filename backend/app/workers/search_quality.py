"""ARQ cron job search_quality (M91): keeps the venue ranking lists fresh, ranks references that have no venue tier
and checks older search hits against their query. Hourly, so references written by other paths (citations,
enrichment) rank within the hour; search runs rank their own hits as they store them."""

import logging

import httpx

from app.config import settings
from app.core.papers import paper_sources
from app.core.search import similarity, venue_ranks
from app.db import SessionLocal
from app.providers import openalex

logger = logging.getLogger(__name__)

SEARCH_QUALITY_JOB_TIMEOUT = 1800
CORE_TIMEOUT = httpx.Timeout(60.0)


async def _refresh_lists(session, transport) -> None:
    sources = await paper_sources.get(session)
    async with (
        httpx.AsyncClient(timeout=CORE_TIMEOUT, follow_redirects=True, transport=transport) as core_client,
        openalex.new_client(
            email=sources.contact_email, api_key=sources.api_keys.get("openalex"), transport=transport
        ) as openalex_client,
    ):
        core_rows = await venue_ranks.fetch_core(core_client)
        openalex_sources = await venue_ranks.fetch_openalex(openalex_client)
    stored = await venue_ranks.refresh(session, core_rows, openalex_sources)
    logger.info(
        "venue ranks refreshed: %d keys from %d CORE rows and %d OpenAlex sources",
        stored,
        len(core_rows),
        len(openalex_sources),
    )


async def search_quality(ctx: dict) -> dict:
    """ctx["transport"] is a test's MockTransport. A failed download is logged and tried again next hour."""
    transport = ctx.get("transport")
    async with SessionLocal() as session:
        # the fake discovery provider (tests, e2e) never reaches the network: lists come from the test's transport
        if await venue_ranks.is_stale(session) and (transport is not None or settings.discovery_provider != "fake"):
            try:
                await _refresh_lists(session, transport)
            except (httpx.HTTPError, KeyError, ValueError):
                # nothing written yet: a download fails before refresh() touches the table
                logger.warning("venue ranking lists not refreshed", exc_info=True)
        venue_ranks.forget_index()  # another process may have refreshed them
        ranked = checked = 0
        while batch := await venue_ranks.rank_unranked(session):
            ranked += batch
        while batch := await venue_ranks.check_unchecked_hits(session):
            checked += batch
        scored = 0
        for workspace_id in await similarity.workspaces_with_hits(session):
            scored += await similarity.score_quietly(session, workspace_id)
    return {"ranked": ranked, "checked": checked, "scored": scored}
