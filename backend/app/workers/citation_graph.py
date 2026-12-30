"""ARQ job citation_graph_search (M92): fills a "Find through citations" run from OpenAlex. All or nothing: an error
before the results are stored leaves none of them, and marks the run failed with the reason in plain words in
stats_json["graph"]["error"].
ponytail: a hard kill (the job timeout, a worker restart) still leaves it running, as with keyword runs."""

import logging
import uuid
from datetime import datetime, timezone

import httpx

from app.config import settings
from app.core.papers import paper_sources
from app.core.platform.redact import redact
from app.core.search import citation_graph, similarity
from app.core.search.workspace_search import get_run
from app.db import SessionLocal
from app.providers import discovery_fake, openalex

logger = logging.getLogger(__name__)

CITATION_GRAPH_JOB_TIMEOUT = 1800
_ERROR_MAX_CHARS = 200


def _in_words(exc: Exception) -> str:
    """What went wrong, for the run summary's "OpenAlex couldn't help: …"."""
    if isinstance(exc, citation_graph.UnknownPapers):
        return str(exc)
    if isinstance(exc, httpx.HTTPStatusError):
        return f"it answered HTTP {exc.response.status_code}, try again later"
    if isinstance(exc, httpx.TransportError):
        return "the connection failed, try again later"
    if isinstance(exc, (KeyError, ValueError, TypeError)):
        return "its answer wasn't in the expected shape"
    return redact(f"{type(exc).__name__}: {exc}")[:_ERROR_MAX_CHARS]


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
            await session.commit()
            await similarity.score_quietly(session, run.workspace_id)  # so the order is final when the page shows it
            await session.refresh(run)
            run.status = "exhausted"
        except Exception as exc:  # any failure must end the run, or it shows as running forever
            logger.warning("citation graph run %s failed", run_id, exc_info=True)
            await session.rollback()
            run = await get_run(session, uuid.UUID(run_id))
            graph["error"] = _in_words(exc)
            run.status = "failed"
        run.stats_json = {**run.stats_json, "graph": graph}
        run.stopped_at = datetime.now(timezone.utc)
        await session.commit()
