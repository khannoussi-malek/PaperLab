import os
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import datetime
from urllib.parse import urlparse

from arq import create_pool
from arq.connections import RedisSettings
from fastapi import FastAPI, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import TypeAdapter
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api import (
    briefs,
    charts,
    chat,
    checks,
    datasets,
    discovery,
    embedding,
    graph,
    health,
    history,
    lenses,
    links,
    llm,
    notes,
    novelty,
    papers,
    quiz,
    section_reads,
    triage,
    voice,
    workspaces,
)
from app.api import citations as citations_api
from app.api import evidence_cards as evidence_cards_api
from app.api import five_cs_draft as five_cs_draft_api
from app.api import handout as handout_api
from app.api import later_work as later_work_api
from app.api import links_draft as links_draft_api
from app.api import manuscript_checks as manuscript_checks_api
from app.api import manuscript_diagrams as manuscript_diagrams_api
from app.api import manuscript_doi_check as manuscript_doi_check_api
from app.api import manuscript_draft_review as manuscript_draft_review_api
from app.api import manuscript_review as manuscript_review_api
from app.api import manuscript_section_review as manuscript_section_review_api
from app.api import manuscripts as manuscripts_api
from app.api import marks as marks_api
from app.api import mcp as mcp_api
from app.api import nugget_touch as nugget_touch_api
from app.api import nuggets as nuggets_api
from app.api import open_problems as open_problems_api
from app.api import paper_sources as paper_sources_api
from app.api import profile as profile_api
from app.api import reading_bridge as reading_bridge_api
from app.api import reading_plan as reading_plan_api
from app.api import reading_tally as reading_tally_api
from app.api import references as references_api
from app.api import reporting_guidelines as reporting_guidelines_api
from app.api import saved_searches as saved_searches_api
from app.api import setup as setup_api
from app.api import skills as skills_api
from app.api import workspace_search as workspace_search_api
from app.config import LOCAL_HOSTS, settings
from app.core.papers import paper_sources
from app.core.platform import llm_connections
from app.db import SessionLocal
from app.domain.errors import Conflict, DomainError, Gone, InvalidInput, NotFound

STATUS_BY_ERROR = {NotFound: 404, InvalidInput: 422, Conflict: 409, Gone: 410}

# Methods a cross-site form or fetch can send with no preflight, so Origin is the only defence against them.
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


class FrontendFiles(StaticFiles):
    """The built frontend. index.html is revalidated on every load, so after an update the app's window never
    keeps an old page that points at hashed asset files the new image no longer has; the hashed files keep the
    default headers."""

    def file_response(self, full_path, stat_result, scope, status_code=200):
        response = super().file_response(full_path, stat_result, scope, status_code)
        if os.path.basename(full_path) == "index.html":
            response.headers["Cache-Control"] = "no-cache"
        return response


def serve_frontend(app: FastAPI, folder: str) -> None:
    """The release image (FRONTEND_DIST): the frontend at / after every router, so /api/* always wins, only local Host
    names, and no cross-site write (a browser always sends Origin on those; curl and the MCP script, which send none,
    are unaffected). Both defences are added whenever FRONTEND_DIST is set, even if the folder itself is missing, so
    only the mount below is behind the isdir check. No folder at all: nothing changes."""
    if not folder:
        return
    # The only Host names the release image answers (spec §3): a web page in the user's browser can rebind its own name
    # to 127.0.0.1, but it still sends that name, so it can't read the library as same-origin. (LOCAL_HOSTS: config.py)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=LOCAL_HOSTS)

    @app.middleware("http")
    async def same_origin_writes(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        origin = request.headers.get("origin")
        if request.method not in SAFE_METHODS and origin is not None and urlparse(origin).hostname not in LOCAL_HOSTS:
            return JSONResponse({"detail": "Cross-site request refused"}, status_code=403)
        return await call_next(request)

    if not os.path.isdir(folder):
        return
    app.mount("/", FrontendFiles(directory=folder, html=True), name="frontend")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.arq = await create_pool(RedisSettings.from_dsn(settings.redis_url))
    async with SessionLocal() as session:
        await llm_connections.seed_from_env(
            session, settings.llm_provider, settings.llm_model, settings.ollama_url, settings.anthropic_api_key
        )
        await paper_sources.seed_from_env(session, settings.openalex_mailto, settings.semantic_scholar_api_key)
    yield
    await app.state.arq.aclose()


# Included in this order: it is the order routes match in.
ROUTERS = (
    health.router,
    papers.router,
    triage.router,
    lenses.router,
    section_reads.router,
    quiz.router,
    marks_api.router,
    reading_plan_api.router,
    five_cs_draft_api.router,
    nuggets_api.router,
    links_draft_api.router,
    open_problems_api.router,
    handout_api.router,
    nugget_touch_api.router,
    reading_tally_api.router,
    later_work_api.router,
    briefs.router,
    checks.router,
    reading_bridge_api.router,
    reading_bridge_api.workspace_router,
    notes.router,
    chat.router,
    workspaces.router,
    citations_api.router,
    workspace_search_api.router,
    saved_searches_api.router,
    evidence_cards_api.router,
    manuscripts_api.router,
    reporting_guidelines_api.router,
    manuscript_review_api.router,
    manuscript_checks_api.router,
    manuscript_doi_check_api.router,
    manuscript_section_review_api.router,
    manuscript_draft_review_api.router,
    manuscript_diagrams_api.router,
    datasets.router,
    charts.router,
    llm.router,
    embedding.router,
    novelty.router,
    discovery.router,
    graph.router,
    paper_sources_api.router,
    references_api.router,
    links.router,
    mcp_api.router,
    setup_api.router,
    voice.router,
    skills_api.router,
    profile_api.router,
    history.router,
)


def _error_extras(exc: DomainError) -> dict:
    """The details a DomainError's body carries beside its code."""
    # no_free_pdf says what it tried and where a free copy may be (M63)
    extra = {key: exc.details[key] for key in ("tried", "free_copies") if key in exc.details}
    # extras: manuscript file and cap (M27a), allowed/max
    for key in ("path", "limit", "count", "allowed", "max", "available", "likely_calls", "max_calls"):
        if key in exc.details:
            extra[key] = exc.details[key]
    if "updated_at" in exc.details:  # file_changed: the file's clock; pydantic's UTC form (Z) matches the bodies
        extra["updated_at"] = TypeAdapter(datetime).dump_python(exc.details["updated_at"], mode="json")
    for key in ("model", "host"):  # remote_model_needs_confirm names the model and where the text would go
        if key in exc.details:
            extra[key] = str(exc.details[key])
    for key in ("paper_id", "kept_id"):  # already_in_library (M66) and paper_merged (R19) say which paper
        if key in exc.details:
            extra[key] = str(exc.details[key])
    return extra


async def _domain_error(_: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse({"detail": str(exc), **_error_extras(exc)}, status_code=STATUS_BY_ERROR.get(type(exc), 400))


async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # FastAPI's own handler echoes each error's `input`, and a model-level error echoes the whole body: an API
    # key sent in the wrong shape would come back in the response. Same body otherwise.
    errors = [{key: value for key, value in error.items() if key != "input"} for error in exc.errors()]
    return JSONResponse({"detail": jsonable_encoder(errors)}, status_code=422)


def create_app() -> FastAPI:
    app = FastAPI(title="PaperLab", lifespan=lifespan)
    for router in ROUTERS:
        app.include_router(router)
    app.add_exception_handler(DomainError, _domain_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    serve_frontend(app, settings.frontend_dist)
    return app


app = create_app()
