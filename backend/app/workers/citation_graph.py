"""ARQ job citation_graph_search (M92): fills a "Find through citations" run from OpenAlex. A failure marks the run
failed with the reason in stats_json["graph"]["error"]; nothing it stored before failing is lost."""

import logging
import uuid
from datetime import datetime, timezone

import httpx

from app.config import settings
from app.core.papers import paper_sources
from app.core.platform.redact import redact
from app.core.search import citation_graph
from app.core.search.workspace_search import get_run
from app.db import SessionLocal
from app.providers import discovery_fake, openalex

logger = logging.getLogger(__name__)

CITATION_GRAPH_JOB_TIMEOUT = 1800
_ERROR_MAX_CHARS = 200


async def citation_graph_search(ctx: dict, run_id: str) -> None:
    """ctx["transport"] is a test's MockTransport."""
    transport = ctx.get("transport")
    if transport is None and settings.discovery_provider == "fake":
        transport = discovery_fake.transport()
    async with SessionLocal() as session:
        run = await get_run(session, uuid.UUID(run_id))
        if run.status != "running":
            return
        sources = await paper_sources.get(session)
        graph = dict(run.stats_json.get("graph", {}))
        try:
            async with openalex.new_client(
                email=sources.contact_email, api_key=sources.api_keys.get("openalex"), transport=transport
            ) as http:
                graph.update(await citation_graph.fill(session, http, run))
            run.status = "exhausted"
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            logger.warning("citation graph run %s failed", run_id, exc_info=True)
            await session.rollback()
            run = await get_run(session, uuid.UUID(run_id))
            graph["error"] = redact(str(exc))[:_ERROR_MAX_CHARS]
            run.status = "failed"
        run.stats_json = {**run.stats_json, "graph": graph}
        run.stopped_at = datetime.now(timezone.utc)
        await session.commit()
