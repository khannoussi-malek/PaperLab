import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, File, Query, Request, UploadFile
from pydantic import AwareDatetime

from app.api.deps import DiscoveryDep, SessionDep
from app.core.papers.pipeline_upload import MAX_UPLOAD_PDF_BYTES
from app.core.platform.queue import INGEST_QUEUE
from app.core.search import (
    branches,
    citation_graph,
    hit_import,
    hit_ranking,
    hit_suggest,
    known_papers,
    screening,
    search_hits,
    snowball_next,
    snowball_run,
    spot_check,
    workspace_search,
)
from app.core.search.hit_paths import paths_to
from app.core.search.hit_provenance import provenance
from app.core.search.hit_ranking import RANKED_LIMIT_MAX
from app.core.search.prisma_export import prisma_export
from app.domain.errors import InvalidInput
from app.schemas.search_tree import (
    BranchIn,
    BranchOut,
    NextItem,
    PrismaExportOut,
    ProvenanceOut,
    ProvLink,
    SnowballNextOut,
    SnowballOut,
    SnowballRequest,
    SuggestHitRequest,
)
from app.schemas.workspace_search import (
    AcceptSuggestions,
    AcceptSuggestionsOut,
    AcquisitionStatus,
    BulkHitReviewUpdate,
    BulkUpdateOut,
    CitationSearchIn,
    ClearHitsOut,
    HitListOut,
    HitOut,
    HitReviewUpdate,
    ImportHitsOut,
    ImportHitsRequest,
    KnownPapersOut,
    RankedHitsOut,
    ScreeningCriteriaUpdate,
    ScreeningStateOut,
    SearchRunCreate,
    SearchRunOut,
    SearchRunSummary,
    SpotCheckOut,
    Stage1Status,
    SuggestStart,
)

router = APIRouter(prefix="/api/workspaces/{workspace_id}/search", tags=["workspace-search"])


async def _enqueue(request: Request, run_id: uuid.UUID) -> None:
    await request.app.state.arq.enqueue_job("run_workspace_search", str(run_id))


async def _enqueue_ingest(request: Request, paper_id: uuid.UUID) -> None:
    await request.app.state.arq.enqueue_job("ingest_paper", str(paper_id), _queue_name=INGEST_QUEUE)


@router.post("/runs", status_code=201)
async def start_run(
    workspace_id: uuid.UUID, payload: SearchRunCreate, session: SessionDep, request: Request
) -> SearchRunOut:
    run = await workspace_search.start_run(
        session, workspace_id, payload.query, payload.filters, payload.sources, payload.query_overrides,
    )
    await _enqueue(request, run.id)
    return await workspace_search.run_out(session, run)


@router.post("/runs/{run_id}")
async def continue_run(
    workspace_id: uuid.UUID, run_id: uuid.UUID, session: SessionDep, request: Request
) -> SearchRunOut:
    run = await workspace_search.continue_run(session, workspace_id, run_id)
    await _enqueue(request, run_id)
    return await workspace_search.run_out(session, run)


@router.post("/runs/{run_id}/stop")
async def stop_run(workspace_id: uuid.UUID, run_id: uuid.UUID, session: SessionDep) -> SearchRunOut:
    return await workspace_search.run_out(
        session, await workspace_search.stop_run(session, run_id, workspace_id=workspace_id))


@router.get("/runs")
async def list_runs(
    workspace_id: uuid.UUID, session: SessionDep, limit: Annotated[int, Query(ge=1, le=100)] = 20
) -> list[SearchRunSummary]:
    return await workspace_search.run_summaries(
        session, await workspace_search.list_runs(session, workspace_id, limit))


@router.post("/graph", status_code=201)
async def find_through_citations(
    workspace_id: uuid.UUID, session: SessionDep, request: Request, payload: CitationSearchIn | None = None
) -> SearchRunOut:
    """M92: a citation-graph run from the workspace's papers and relevant hits, or from pasted references, filled in
    the background."""
    run = await citation_graph.start(session, workspace_id, payload.references if payload else None)
    await request.app.state.arq.enqueue_job("citation_graph_search", str(run.id))
    return await workspace_search.run_out(session, run)


@router.get("/runs/{run_id}")
async def get_run(workspace_id: uuid.UUID, run_id: uuid.UUID, session: SessionDep) -> SearchRunOut:
    return await workspace_search.run_out(
        session, await workspace_search.get_run(session, run_id, workspace_id=workspace_id))


@router.get("/hits")
async def list_hits(
    workspace_id: uuid.UUID, session: SessionDep, limit: Annotated[int, Query(gt=0)] = 50,
    after: str | None = None, stage1_status: Stage1Status | Literal["undecided"] | None = None,
    acquisition_status: AcquisitionStatus | None = None, sort: Literal["ai", "best"] | None = None,
    min_relevance: Annotated[int | None, Query(ge=1, le=5)] = None,
    saved_search_id: uuid.UUID | None = None, found_after: AwareDatetime | None = None,
) -> HitListOut:
    items, next_cursor = await search_hits.list_hits(
        session,
        workspace_id,
        search_hits.HitFilters(
            stage1_status=stage1_status,
            acquisition_status=acquisition_status,
            min_relevance=min_relevance,
            saved_search_id=saved_search_id,
            found_after=found_after,
        ),
        limit=limit,
        after=after,
        sort=sort,
    )
    return HitListOut(items=items, next_cursor=next_cursor)


@router.get("/hits/ranked")
async def ranked_hits(
    workspace_id: uuid.UUID, session: SessionDep, limit: Annotated[int, Query(gt=0, le=RANKED_LIMIT_MAX)] = 200,
    saved_search_id: uuid.UUID | None = None, found_after: AwareDatetime | None = None,
) -> RankedHitsOut:
    return await hit_ranking.ranked_hits(session, workspace_id, limit, saved_search_id, found_after)


@router.get("/hits/spot-check")
async def spot_check_hits(
    workspace_id: uuid.UUID, session: SessionDep, since: AwareDatetime | None = None
) -> SpotCheckOut:
    return await spot_check.spot_check(session, workspace_id, since)


@router.get("/known-papers")
async def get_known_papers(workspace_id: uuid.UUID, session: SessionDep) -> KnownPapersOut:
    return await known_papers.known_papers(session, workspace_id)


@router.get("/screening")
async def get_screening(workspace_id: uuid.UUID, session: SessionDep) -> ScreeningStateOut:
    return await screening.get_state(session, workspace_id)


@router.put("/screening")
async def put_screening(
    workspace_id: uuid.UUID, payload: ScreeningCriteriaUpdate, session: SessionDep
) -> ScreeningStateOut:
    given = {
        key: getattr(payload, field) for key, field in (
            ("criteria", "criteria"), ("research_question", "research_question"),
            ("inclusion", "inclusion_criteria"), ("exclusion", "exclusion_criteria"),
        ) if field in payload.model_fields_set
    }
    # Settings-only saves must not touch criteria: set_criteria refuses (409) while a job runs.
    state = (
        await screening.set_criteria(session, workspace_id, **given) if given
        else await screening.get_state(session, workspace_id)
    )
    fields = payload.model_fields_set
    if fields & {"prescreen_after_scheduled_runs", "auto_import_min_relevance"}:
        # The core call overwrites the bar, so a subset keeps whatever is stored for the other setting.
        state = await screening.set_prescreen_settings(
            session, workspace_id,
            after_scheduled_runs=payload.prescreen_after_scheduled_runs,
            auto_import_min_relevance=(
                payload.auto_import_min_relevance if "auto_import_min_relevance" in fields
                else state["auto_import_min_relevance"]
            ),
        )
    return state


@router.post("/suggestions")
async def start_suggestions(
    workspace_id: uuid.UUID, payload: SuggestStart, request: Request, session: SessionDep
) -> ScreeningStateOut:
    if payload.run_id is not None:
        await workspace_search.get_run(session, payload.run_id, workspace_id=workspace_id)  # 404 if foreign
    state = await screening.start_suggestions(session, workspace_id, payload.confirm_remote, payload.run_id)
    await request.app.state.arq.enqueue_job("suggest_screening", str(workspace_id))
    return state


@router.post("/suggestions/stop")
async def stop_suggestions(workspace_id: uuid.UUID, session: SessionDep) -> ScreeningStateOut:
    return await screening.stop_suggestions(session, workspace_id)


@router.post("/hits/accept-suggestions")
async def accept_suggestions(
    workspace_id: uuid.UUID, payload: AcceptSuggestions, session: SessionDep
) -> AcceptSuggestionsOut:
    result = await screening.accept_suggestions(session, workspace_id, payload.hit_ids)
    return AcceptSuggestionsOut(accepted=result.accepted, skipped=result.skipped)


@router.delete("/hits")
async def clear_hits(workspace_id: uuid.UUID, session: SessionDep) -> ClearHitsOut:
    deleted = await search_hits.clear_hits(session, workspace_id)
    return ClearHitsOut(deleted=deleted)


# Registered before "/hits/{hit_id}": both are PATCH routes and Starlette matches path templates in registration
# order, so "/hits/bulk" must come first or a PATCH to it would be swallowed by "/hits/{hit_id}" (and fail there
# trying to parse "bulk" as a UUID).
@router.patch("/hits/bulk")
async def patch_hits_bulk(workspace_id: uuid.UUID, payload: BulkHitReviewUpdate, session: SessionDep) -> BulkUpdateOut:
    count = await search_hits.bulk_review_hits(
        session, workspace_id, payload.hit_ids, payload.stage1_status, payload.stage1_exclude_reason, payload.priority,
    )
    return BulkUpdateOut(updated=count)


@router.patch("/hits/{hit_id}")
async def patch_hit(
    workspace_id: uuid.UUID, hit_id: uuid.UUID, payload: HitReviewUpdate, session: SessionDep
) -> HitOut:
    return await search_hits.review_hit(session, hit_id, workspace_id, payload)


@router.get("/hits/{hit_id}")
async def get_hit_route(workspace_id: uuid.UUID, hit_id: uuid.UUID, session: SessionDep) -> HitOut:
    return await search_hits.get_hit(session, hit_id, workspace_id)


@router.post("/hits/{hit_id}/suggest")
async def suggest_hit(
    workspace_id: uuid.UUID, hit_id: uuid.UUID, session: SessionDep, payload: SuggestHitRequest | None = None
) -> HitOut:
    allow_remote = payload.confirm_remote if payload else False
    return await hit_suggest.suggest_one(session, workspace_id, hit_id, allow_remote=allow_remote)


@router.post("/hits/import")
async def import_hits(
    workspace_id: uuid.UUID, payload: ImportHitsRequest, session: SessionDep, providers: DiscoveryDep, request: Request
) -> ImportHitsOut:
    result = await hit_import.import_hits(session, providers, workspace_id, payload.hit_ids)
    for paper_id in result.paper_ids:
        await _enqueue_ingest(request, paper_id)
    return ImportHitsOut(imported=result.imported, failed=result.failed)


@router.post("/hits/{hit_id}/upload")
async def upload_hit_pdf(
    workspace_id: uuid.UUID, hit_id: uuid.UUID, session: SessionDep, request: Request,
    file: UploadFile = File(...),
) -> HitOut:
    too_large = InvalidInput("pdf_too_large", max_mb=MAX_UPLOAD_PDF_BYTES // 1024 // 1024)
    if (file.size or 0) > MAX_UPLOAD_PDF_BYTES:  # refused unread when the size is known, as the paper route does
        raise too_large
    if len(content := await file.read()) > MAX_UPLOAD_PDF_BYTES:
        raise too_large
    hit, created = await hit_import.upload_hit_pdf(session, workspace_id, hit_id, file.filename, content)
    if created:
        await _enqueue_ingest(request, hit["paper_id"])
    return hit


@router.post("/snowball")
async def snowball_route(
    workspace_id: uuid.UUID, payload: SnowballRequest, session: SessionDep, providers: DiscoveryDep,
) -> SnowballOut:
    result = await snowball_run.snowball(
        session, providers, workspace_id, payload.seed_paper_ids, payload.seed_hit_ids,
        snowball_run.Directions(payload.backward, payload.forward),
    )
    return SnowballOut(new_hits=result.new_hits, skipped_seeds=result.skipped_seeds, errors=result.errors)


@router.get("/snowball-next")
async def snowball_next_route(workspace_id: uuid.UUID, session: SessionDep) -> list[NextItem]:
    return await snowball_next.snowball_next(session, workspace_id)


@router.post("/snowball-next/run")
async def run_snowball_next_route(
    workspace_id: uuid.UUID, session: SessionDep, providers: DiscoveryDep
) -> SnowballNextOut:
    return await snowball_next.run_snowball_next(session, providers, workspace_id)


@router.put("/branch")
async def set_branch_route(workspace_id: uuid.UUID, payload: BranchIn, session: SessionDep) -> BranchOut:
    return await branches.set_branch(session, workspace_id, payload)


@router.get("/prisma")
async def prisma_export_route(workspace_id: uuid.UUID, session: SessionDep, runs: str = "all") -> PrismaExportOut:
    run_id: uuid.UUID | None = None
    if runs != "all":
        try:
            run_id = uuid.UUID(runs)
        except ValueError as exc:
            raise InvalidInput(f"invalid runs value: {runs!r}") from exc
    export = await prisma_export(session, workspace_id, run_id)
    return export


@router.get("/provenance")
async def provenance_route(
    workspace_id: uuid.UUID, session: SessionDep, all_hits_run: uuid.UUID | None = None
) -> ProvenanceOut:
    return await provenance(session, workspace_id, all_hits_run_id=all_hits_run)


@router.get("/hits/{hit_id}/paths")
async def hit_paths_route(workspace_id: uuid.UUID, hit_id: uuid.UUID, session: SessionDep) -> list[list[ProvLink]]:
    return await paths_to(session, workspace_id, hit_id)
