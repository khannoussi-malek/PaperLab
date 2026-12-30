import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.search.source_registry import DISCOVERY_SOURCE_IDS

# Mirrors the DB CHECK constraints on workspace_search_hits (migrations 0013, 0051): Literal + Field bounds reject a
# garbage value with a clean 422 in the schema layer, before it can reach the DB as an IntegrityError/500.
Stage1Status = Literal["relevant", "not_relevant", "maybe"]
ExcludeReason = Literal["wrong_topic", "wrong_study_type", "duplicate", "language", "inaccessible", "other"]
TopicFit = Literal["same_topic", "related_topic", "different_topic", "out_of_scope"]
AcquisitionStatus = Literal["not_attempted", "queued", "imported", "failed", "manual", "awaiting_pdf"]
# Search/discovery sources only (spec §6) — Unpaywall is DOI-only enrichment, never fanned out to by search_batch
# (app/core/papers/paper_sources.py's own comment: "Unpaywall only adds PDF links"). Derived from the registry's own
# `is_discovery_source` flag (Phase 0), not hand-listed — a source present here but missing from
# source_registry.PAGE_FUNCS is now impossible by construction, closing the C1 bug class structurally.
SearchSource = Literal[*DISCOVERY_SOURCE_IDS]


class SearchRunCreate(BaseModel):
    query: str
    filters: dict = {}
    # An empty list has no cursors to page, so the worker would spin through MAX_BATCH_ITERATIONS doing nothing
    # before exiting — harmless but wasteful; reject it instead (bundled minor).
    sources: list[SearchSource] = Field(min_length=1)
    query_overrides: dict = {}


def _continuation(status: str, stats: dict, left: list[str]) -> dict:
    """What the UI and the tools need to offer Continue: a run that isn't running and still has sources to page."""
    return {
        "can_continue": status != "running" and bool(left), "sources_left": left,
        "paused_sources": stats.get("paused_sources", []),
    }


class SourceResult(BaseModel):
    """What one source did. `state`: complete (ran dry), paused (Continue fetches more), cooling_down (failing and
    retrying, or was when the run ended), gave_up, disabled, or fetching while the run runs."""

    source: str
    state: str
    raw_count: int = 0
    new_hits: int = 0  # new to the workspace; a paper two sources found counts for both
    last_error: str | None = None
    reason: str | None = None


class SourceWarning(BaseModel):
    source: str
    message: str


class PrescreenCounts(BaseModel):
    judged: int = 0  # a model read the title and abstract
    not_judged: int = 0  # no usable abstract, or the model failed: `unsure`, whatever the abstract would have said
    not_asked: int = 0


class SnowballSeed(BaseModel):
    id: str
    kind: Literal["hit", "paper"]
    title: str
    found: dict[str, int]
    new: dict[str, int]
    skipped: str | None = None
    error: str | None = None  # both directions' messages joined, for the Runs list
    errors: dict[str, str | None] = {"cites": None, "cited_by": None}
    done: list[str] = []  # directions that finished without error
    hit_id: str | None = None  # the seed's hit (a paper seed's earliest hit); None for a hand-added paper


class SnowballStats(BaseModel):
    """What a snowball run did, per seed (stats_json["snowball"])."""

    seeds: list[SnowballSeed]
    directions: list[str]


class RunReport(BaseModel):
    """The same fields on get_search_run and list_search_runs. `outcome`: running, complete (every source ran dry) or
    partial (see `source_results`). `status` stays as it was: `exhausted` only means the job ended."""

    hit_count: int = 0
    per_source_raw_count: dict[str, int] = {}
    failed_sources: list[str] = []
    source_results: list[SourceResult] = []
    outcome: str = "running"
    warnings: list[SourceWarning] = []
    prescreen: PrescreenCounts = PrescreenCounts()
    snowball: SnowballStats | None = None


class SearchRunOut(RunReport):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    query_text: str
    filters_json: dict
    query_overrides_json: dict
    sources_json: list[str]
    status: str
    started_at: datetime
    stopped_at: datetime | None
    stats_json: dict
    # Filled by workspace_search.run_out from the run's cursors (defaults: a bare run row still validates).
    can_continue: bool = False
    sources_left: list[str] = []
    paused_sources: list[str] = []  # sources that hit the per-pass limit in the latest pass

    def with_report(self, left: list[str], report: dict) -> "SearchRunOut":
        return self.model_copy(update={**_continuation(self.status, self.stats_json, left), **report})


class SearchRunSummary(RunReport):
    """A run without its full stats_json, so a list of them stays small."""

    id: uuid.UUID
    query_text: str
    status: str
    started_at: datetime
    stopped_at: datetime | None
    sources_json: list[str]
    can_continue: bool = False
    sources_left: list[str] = []
    paused_sources: list[str] = []

    @classmethod
    def from_run(cls, run, left: list[str], report: dict, label: str | None = None) -> "SearchRunSummary":
        return cls(
            **_continuation(run.status, run.stats_json or {}, left), **report,
            id=run.id, query_text=label or run.query_text, status=run.status, started_at=run.started_at,
            stopped_at=run.stopped_at, sources_json=run.sources_json,
        )


class HitOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    run_id: uuid.UUID
    external_ref_id: uuid.UUID | None
    source_method: str
    normalized_title: str
    first_seen_at: datetime
    stage1_status: str | None
    stage1_exclude_reason: str | None
    stage1_note: str | None
    priority: int | None
    topic_fit: str | None
    acquisition_status: str
    paper_id: uuid.UUID | None
    # From the hit's linked ExternalRef (I7): the real title/authors/year/venue/doi are one join away, so Manual
    # acquisition and stage-1 screening don't have to show only `normalized_title`. None when external_ref_id is
    # None (defaults let a bare WorkspaceSearchHit still validate without these looked up).
    title: str | None = None
    authors: list[str] | None = None
    year: int | None = None
    venue: str | None = None
    doi: str | None = None
    abstract: str | None = None
    # Every provider that has ever matched this hit's linked ExternalRef, trust-order first — [] when
    # external_ref_id is None, same as the other linked-ref fields above.
    sources: list[str] = []
    # M59 triage: what the providers said about where the paper was published; peer_review comes from source_type only.
    source_type: str | None = None
    published_doi: str | None = None
    published_venue: str | None = None
    peer_review: Literal["true", "false", "unknown"] = "unknown"
    # M91: how respected the venue is, 1 top … 5 unranked (core/search/venue_tier.py), with the list's own label
    # ("CORE A*", "JUFO 2", "Preprint"); None until ranked. query_match False: the hit doesn't mention every part
    # of its search query (None: not checked yet, found by snowballing, or no abstract to tell by).
    venue_tier: int | None = None
    venue_rank: str | None = None
    query_match: bool | None = None
    # M92: how many of the owner's papers the hit links to by citation; None when no citation search reached it
    graph_links: int | None = None
    # From the hit's linked SearchRunEligibility row (paper_id, run_id): stage-2 screening verdict, one join away
    # (Task 4). None when no verdict has been recorded yet for this hit's own run.
    stage2_status: str | None = None
    stage2_exclude_reason: str | None = None
    # M31b: the local model's suggestion, never a decision (spec §4.5).
    suggestion: str | None = None
    suggestion_reason: str | None = None
    suggestion_note: str | None = None
    suggestion_model: str | None = None
    suggested_at: datetime | None = None
    suggestion_relevance: int | None = None
    suggestion_quotes: list[str] | None = None
    suggestion_confidence: str | None = None
    suggestion_flags: list[str] | None = None
    suggestion_prompt_version: int | None = None


class HitListOut(BaseModel):
    items: list[HitOut]
    next_cursor: str | None


class CitationSearchIn(BaseModel):
    """`references`: DOIs or a .bib to start from instead of the workspace's own papers."""

    references: str | None = Field(default=None, max_length=1_000_000)


class RankedHitsOut(BaseModel):
    """Unscreened hits, most likely relevant first (M31a). No cursor: the order changes after every decision."""

    items: list[HitOut]
    trained: bool
    total_unscreened: int
    streak: int
    threshold: int
    show_stop_hint: bool


class SpotCheckOut(BaseModel):
    """Hits picked at random from the unscreened ones; `items` are those still undecided, `relevant` counts maybe."""

    items: list[HitOut]
    size: int
    checked: int
    relevant: int
    as_of: datetime  # send it back as `since` to get the same hits again


class KnownPaper(BaseModel):
    id: uuid.UUID
    title: str


class KnownPapersOut(BaseModel):
    """The papers the owner added to the workspace themselves (not from its results): how many the results include."""

    total: int
    found: int
    missed: list[KnownPaper]


class ScreeningStateOut(BaseModel):
    criteria: str | None  # = inclusion_criteria, for the old UI
    research_question: str | None = None
    inclusion_criteria: str | None = None
    exclusion_criteria: str | None = None
    prescreen_after_scheduled_runs: bool = True
    auto_import_min_relevance: int | None = None
    suggest_run_id: uuid.UUID | None = None
    ranked_used: bool
    suggest_status: Literal["idle", "running", "stopping"]
    suggest_done: int  # judged and not judged together: read `judged` for what a model actually rated
    suggest_total: int
    suggest_error: str | None
    judged: int = 0  # the workspace's hits a model rated
    not_judged: int = 0  # `unsure` with no rating: no usable abstract, or the model failed
    capped: str | None = None  # D265: "200 of 8226" when the last auto pre-screen left hits for a manual Suggest
    capped_left: int | None = None
    model_label: str | None
    model_is_local: bool | None
    model_host: str | None


class ScreeningCriteriaUpdate(BaseModel):
    criteria: str | None = Field(default=None, max_length=4000)  # core.screening.CRITERIA_MAX_CHARS; = inclusion
    research_question: str | None = Field(default=None, max_length=4000)
    inclusion_criteria: str | None = Field(default=None, max_length=4000)
    exclusion_criteria: str | None = Field(default=None, max_length=4000)
    prescreen_after_scheduled_runs: bool | None = None
    auto_import_min_relevance: Literal[4, 5] | None = None  # None = off


class SuggestStart(BaseModel):
    confirm_remote: bool = False
    run_id: uuid.UUID | None = None


class AcceptSuggestions(BaseModel):
    hit_ids: list[uuid.UUID] = Field(max_length=5000)


class AcceptSuggestionsOut(BaseModel):
    accepted: int
    skipped: list[uuid.UUID]


def _reason_required_on_exclude(status: str | None, reason: str | None) -> None:
    if status == "not_relevant" and not reason:
        raise ValueError("stage1_exclude_reason is required when stage1_status is not_relevant")


class HitReviewUpdate(BaseModel):
    stage1_status: Stage1Status | None = None
    stage1_exclude_reason: ExcludeReason | None = None
    stage1_note: str | None = None
    priority: int | None = Field(default=None, ge=1, le=5)
    topic_fit: TopicFit | None = None

    @model_validator(mode="after")
    def exclude_needs_a_reason(self):
        _reason_required_on_exclude(self.stage1_status, self.stage1_exclude_reason)
        return self


class BulkHitReviewUpdate(BaseModel):
    hit_ids: list[uuid.UUID]
    stage1_status: Stage1Status
    stage1_exclude_reason: ExcludeReason | None = None
    priority: int | None = Field(default=None, ge=1, le=5)

    @model_validator(mode="after")
    def exclude_needs_a_reason(self):
        _reason_required_on_exclude(self.stage1_status, self.stage1_exclude_reason)
        return self


class BulkUpdateOut(BaseModel):
    updated: int


class ImportHitsRequest(BaseModel):
    hit_ids: list[uuid.UUID] | None = None


class ImportHitsOut(BaseModel):
    imported: int
    failed: int


class ClearHitsOut(BaseModel):
    deleted: int


