import logging

from arq import func
from arq.connections import RedisSettings
from arq.constants import in_progress_key_prefix
from arq.cron import cron

from app.config import settings
from app.core.chat.answer_check_run import ANSWER_CHECK_JOB_TIMEOUT
from app.core.history import actor
from app.core.notes.evidence_cards import JOB_TIMEOUT as EVIDENCE_CARDS_JOB_TIMEOUT
from app.core.platform.queue import INGEST_QUEUE
from app.workers.answer_check import check_answer
from app.workers.citation_graph import CITATION_GRAPH_JOB_TIMEOUT, citation_graph_search
from app.workers.citations_import import IMPORT_JOB_TIMEOUT, import_citations
from app.workers.evidence_cards import MAX_TRIES as EVIDENCE_CARDS_MAX_TRIES
from app.workers.evidence_cards import generate_evidence_cards
from app.workers.harvest import (
    ACL_HARVEST_JOB_TIMEOUT,
    BIORXIV_HARVEST_JOB_TIMEOUT,
    HARVEST_JOB_TIMEOUT,
    harvest_acl_anthology,
    harvest_biorxiv,
    harvest_iacr_eprint,
    harvest_medrxiv,
)
from app.workers.header_jobs import add_chunk_headers, queue_chunk_headers
from app.workers.hit_enrichment import ENRICH_JOB_TIMEOUT, enrich_hits
from app.workers.ingest import INGEST_JOB_TIMEOUT, MAX_TRIES, embed_rest, index_abstract, ingest_paper, reembed_paper
from app.workers.manuscript_diagrams import (
    DIAGRAM_JOB_TIMEOUT,
    compile_manuscript_diagram,
    generate_manuscript_diagram,
)
from app.workers.manuscript_draft_review import DRAFT_REVIEW_JOB_TIMEOUT, review_manuscript_draft
from app.workers.manuscript_evidence import EVIDENCE_JOB_TIMEOUT, verify_manuscript_evidence
from app.workers.manuscript_review import REVIEW_JOB_TIMEOUT, check_manuscript_citations
from app.workers.manuscript_section_review import SECTION_REVIEW_JOB_TIMEOUT, review_manuscript_section
from app.workers.manuscripts import COMPILE_JOB_TIMEOUT, compile_manuscript
from app.workers.paper_biblio import fill_paper_biblio
from app.workers.paper_enrichment import ENRICH_PAPERS_TIMEOUT, enrich_papers
from app.workers.pdf_recheck import RECHECK_JOB_TIMEOUT, recheck_free_pdfs, recheck_papers, retry_free_pdf
from app.workers.references import EMBED_NOTE_JOB_TIMEOUT, embed_note, fetch_references
from app.workers.saved_searches import schedule_saved_searches
from app.workers.screening_suggest import SUGGEST_JOB_TIMEOUT, suggest_screening
from app.workers.search_quality import SEARCH_QUALITY_JOB_TIMEOUT, search_quality
from app.workers.workspace_search import SEARCH_RUN_JOB_TIMEOUT, run_workspace_search

logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)
# SEARCH_RUN_JOB_TIMEOUT lives in workers/workspace_search.py, not here — the worker's own wall-clock deadline
# check (C2 Important 1) is computed from that same constant, so importing it (rather than redefining a second
# copy here) means the registered job_timeout and the loop's own backstop can never drift apart.


def _to_ingest_queue(job: str):
    """Moves a paper job found on the default queue to the ingest queue. Redis keeps its queue across an update, so an
    install can hold paper jobs queued before they had their own worker.
    ponytail: drop these once no install predates the ingest queue."""

    async def forward(ctx: dict, *args) -> None:
        await ctx["redis"].enqueue_job(job, *args, _queue_name=INGEST_QUEUE)

    return func(forward, name=job)


async def _label_job(ctx: dict) -> None:
    """arq runs this in the job's own task, before the job: what the job changes is labelled as automatic (M42.1)."""
    actor.set_actor("automatic")


class WorkerSettings:
    """Everything but a paper's ingest and re-embed, up to arq's default ten jobs at once."""

    on_job_start = _label_job
    # No on_startup: the search model loads on the first job that needs it, once it is downloaded (D136).
    functions = [
        _to_ingest_queue("ingest_paper"),
        _to_ingest_queue("reembed_paper"),
        fetch_references,
        func(embed_note, timeout=EMBED_NOTE_JOB_TIMEOUT, max_tries=1, keep_result=0),
        func(run_workspace_search, timeout=SEARCH_RUN_JOB_TIMEOUT),
        func(citation_graph_search, timeout=CITATION_GRAPH_JOB_TIMEOUT, max_tries=1),
        # no stored result: the job id frees as soon as it ends, so a re-run after a rate-limited stop starts
        func(enrich_hits, timeout=ENRICH_JOB_TIMEOUT, keep_result=0),
        func(enrich_papers, timeout=ENRICH_PAPERS_TIMEOUT, keep_result=0),
        func(fill_paper_biblio, timeout=60, max_tries=1, keep_result=0),
        func(retry_free_pdf, timeout=600, keep_result=0),
        func(recheck_papers, timeout=RECHECK_JOB_TIMEOUT, keep_result=0),
        func(suggest_screening, timeout=SUGGEST_JOB_TIMEOUT),
        func(generate_evidence_cards, timeout=EVIDENCE_CARDS_JOB_TIMEOUT, max_tries=EVIDENCE_CARDS_MAX_TRIES),
        func(verify_manuscript_evidence, timeout=EVIDENCE_JOB_TIMEOUT, max_tries=1),
        func(check_manuscript_citations, timeout=REVIEW_JOB_TIMEOUT, max_tries=1),
        func(review_manuscript_section, timeout=SECTION_REVIEW_JOB_TIMEOUT, max_tries=1),
        func(review_manuscript_draft, timeout=DRAFT_REVIEW_JOB_TIMEOUT, max_tries=1),
        func(generate_manuscript_diagram, timeout=DIAGRAM_JOB_TIMEOUT, max_tries=1),
        func(compile_manuscript_diagram, timeout=DIAGRAM_JOB_TIMEOUT, max_tries=1),
        func(compile_manuscript, timeout=COMPILE_JOB_TIMEOUT, max_tries=1),
        # one try: the job deletes its uploaded file when it ends, so a retry would have nothing to read
        func(import_citations, timeout=IMPORT_JOB_TIMEOUT, max_tries=1, keep_result=24 * 3600),
        func(check_answer, timeout=ANSWER_CHECK_JOB_TIMEOUT, max_tries=1, keep_result=0),
    ]
    cron_jobs = [
        cron(
            harvest_iacr_eprint,
            name="harvest_iacr_eprint",
            hour={3},
            minute={0},
            run_at_startup=True,
            timeout=HARVEST_JOB_TIMEOUT,
        ),
        cron(
            harvest_biorxiv,
            name="harvest_biorxiv",
            hour={4},
            minute={0},
            run_at_startup=True,
            timeout=BIORXIV_HARVEST_JOB_TIMEOUT,
        ),
        cron(
            harvest_medrxiv,
            name="harvest_medrxiv",
            hour={4},
            minute={30},
            run_at_startup=True,
            timeout=BIORXIV_HARVEST_JOB_TIMEOUT,
        ),
        cron(
            harvest_acl_anthology,
            name="harvest_acl_anthology",
            weekday="sun",
            hour={5},
            minute={0},
            run_at_startup=True,
            timeout=ACL_HARVEST_JOB_TIMEOUT,
        ),
        # never at startup: each worker start would check another RECHECK_CAP papers ("25 a day"). ponytail: a Mac
        # asleep at 05:00 skips that day's run; arq doesn't catch up on missed crons
        cron(
            recheck_free_pdfs,
            name="recheck_free_pdfs",
            hour={5},
            minute={0},
            run_at_startup=False,
            timeout=RECHECK_JOB_TIMEOUT,
        ),
        cron(schedule_saved_searches, name="schedule_saved_searches", second=0, run_at_startup=True),
        # M91: hourly, so references written outside a search run get their venue tier within the hour
        cron(
            search_quality,
            name="search_quality",
            minute={17},
            run_at_startup=True,
            timeout=SEARCH_QUALITY_JOB_TIMEOUT,
        ),
    ]
    redis_settings = RedisSettings.from_dsn(settings.redis_url)


async def _free_dead_ingest_jobs(ctx: dict) -> None:
    """Compose runs one ingest worker and it is only now starting, so a job on its queue marked in progress belongs to a
    worker that died. Left alone, its paper sits frozen for arq's lock: the job timeout + 10 s (21 minutes, measured
    2026-11-04). Only this queue's jobs: the main worker shares this Redis and may really be running its own.
    ponytail: assumes one ingest worker; a second would need a lock of its own before doing this."""
    job_ids = await ctx["redis"].zrange(INGEST_QUEUE, 0, -1)
    if job_ids:
        await ctx["redis"].delete(*(in_progress_key_prefix + job_id.decode() for job_id in job_ids))


async def _start_ingest_worker(ctx: dict) -> None:
    await _free_dead_ingest_jobs(ctx)
    try:  # a database not up yet must not keep the worker from starting; the next start queues them
        await queue_chunk_headers(ctx)
    except Exception:
        logger.exception("queueing chunk-header re-embeds failed; the next start tries again")


class IngestWorkerSettings:
    """A paper's extraction, chunking and embedding, one paper at a time: ten at once ran the worker out of memory
    (2026-10-13). The next queued paper starts as soon as one finishes, while search runs keep the other worker."""

    on_startup = _start_ingest_worker
    on_job_start = _label_job
    queue_name = INGEST_QUEUE
    max_jobs = 1
    max_tries = MAX_TRIES
    job_timeout = INGEST_JOB_TIMEOUT + 60  # a backstop: the deadline inside the job fires first
    functions = [ingest_paper, embed_rest, reembed_paper, index_abstract, add_chunk_headers]
    redis_settings = RedisSettings.from_dsn(settings.redis_url)
