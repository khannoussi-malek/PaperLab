"""PaperLab over MCP, on stdio (M6). Claude Desktop starts it inside the api container (D89):

    docker compose -f <repo>/docker-compose.yml exec -T api python -m mcp_server

Each tool opens a session, calls one core service and returns its dataclasses. There is no SQL and no logic here: a
DomainError becomes a result the client's model can read and retry with (D93). Stdout is the protocol pipe, so
nothing in this process may print.
"""

import functools
import json
import logging
import time
import uuid
from typing import Annotated, Any, Literal, TypedDict

from mcp.server.mcpserver import MCPServer
from mcp.shared.exceptions import MCPError
from mcp.types import (
    INVALID_PARAMS,
    CallToolResult,
    GetPromptResult,
    Prompt,
    PromptArgument,
    PromptMessage,
    TextContent,
    ToolAnnotations,
)
from pydantic import Field

from app.core.chat import claims_batch
from app.core.citations import citations_import_run
from app.core.history import actor
from app.core.manuscripts import (
    manuscript_agent,
    manuscript_agent_checks,
    manuscript_agent_compile,
    manuscript_agent_review,
    manuscript_draft_review,
    manuscript_templates,
    manuscripts,
    reporting_guidelines,
)
from app.core.manuscripts.manuscript_checks import doi_service
from app.core.notes import ai_notes, evidence_card_views, notes
from app.core.papers import library, papers, pipeline, pipeline_add, pipeline_search, pipeline_upload
from app.core.platform import mcp_activity, mcp_reads, skill_prompts, skills
from app.core.platform.mcp_activity import WRITES_DISABLED
from app.core.search import hit_import, screening, search_hits, snowball_run
from app.core.workspaces import graph, novelty, workspaces
from app.db import SessionLocal
from app.domain.errors import DomainError, error_code

logger = logging.getLogger(__name__)


class PromptRefused(MCPError, ValueError):
    """A prompt request that can't be served, with the reason. An MCPError reaches the client as invalid params with
    this text; a plain ValueError would arrive only as "Internal server error"."""

    def __init__(self, message: str):
        super().__init__(INVALID_PARAMS, message)


def _refused(exc: DomainError) -> PromptRefused:
    """The app's not-found wording (or a merged paper's detail)."""
    return PromptRefused(exc.details.get("detail", str(exc)))


async def _prompt_paper(session, raw: str) -> papers.Paper:
    try:
        paper_id = uuid.UUID(raw)
    except ValueError as exc:
        raise PromptRefused("paper_id is not a valid id.") from exc
    try:
        return await papers.get_paper(session, paper_id)
    except DomainError as exc:
        raise _refused(exc) from exc


async def _prompt_workspace(session, name: str) -> str:
    try:
        await workspaces.by_name(session, name)
    except DomainError as exc:
        raise _refused(exc) from exc
    return name.strip()


async def _prompt_targets(
    session, view: skills.SkillView, arguments: dict[str, str]
) -> tuple[papers.Paper | None, str | None]:
    """The paper or the workspace a prompt is about. A `both` skill takes exactly one of them."""
    scope = view.scope
    arguments = {name: value.strip() for name, value in arguments.items() if isinstance(value, str) and value.strip()}
    missing = [name for name in skill_prompts.REQUIRED[scope] if name not in arguments]
    if missing:
        raise PromptRefused(f"Missing required argument: {', '.join(missing)}.")
    if scope == "both":
        given = [name for name in skill_prompts.ARGUMENTS["both"] if arguments.get(name)]
        if not given:
            raise PromptRefused("Give a paper_id or a workspace.")
        if len(given) == 2:
            raise PromptRefused("Give a paper_id or a workspace, not both.")
    if scope == "paper" or (scope == "both" and arguments.get("paper_id")):
        return await _prompt_paper(session, arguments["paper_id"]), None
    return None, await _prompt_workspace(session, arguments["workspace"])


def _is_read_only(tool) -> bool:
    return bool(tool.annotations and tool.annotations.read_only_hint)


def _outcome(response) -> str:
    """ok, or the recoverable error code the tool returned (its structured `error`)."""
    if not getattr(response, "is_error", False):
        return "ok"
    error = (getattr(response, "structured_content", None) or {}).get("error")
    return error if isinstance(error, str) else "failed"


async def _changes_allowed() -> bool:
    async with sessions() as session:
        return await mcp_activity.writes_enabled(session)


async def _log(name: str, arguments: dict, outcome: str, duration_ms: int, is_write: bool) -> None:
    """Logging never breaks a call: a failure goes to the server log and the call's own result is still returned."""
    try:
        async with sessions() as session:
            await mcp_activity.record(
                session, tool=name, arguments=arguments, outcome=outcome, duration_ms=duration_ms, is_write=is_write
            )
    except Exception:
        logger.exception("Could not log the MCP call %r", name)


class PaperLabMCP(MCPServer):
    """The library's MCPServer with the reader's skills offered as prompts (M17.5). Nothing is cached: every list and
    get reads the skills again, so an edit, hide, reset or delete shows on the next call."""

    async def list_prompts(self) -> list[Prompt]:
        async with sessions() as session:
            views = await skills.list_skills(session)
        return [
            Prompt(
                name=skill_prompts.prompt_name(view),
                title=view.label,
                description=view.description or view.label,
                arguments=[PromptArgument(**argument._asdict()) for argument in skill_prompts.prompt_args(view.scope)],
            )
            for view in views
        ]

    async def get_prompt(self, name: str, arguments: dict[str, str] | None = None, context=None) -> GetPromptResult:
        async with sessions() as session:
            views = await skills.list_skills(session)  # hidden skills are not offered, so they are refused here
            view = next((view for view in views if skill_prompts.prompt_name(view) == name), None)
            if view is None:
                raise PromptRefused(f"Unknown prompt: {name}")
            paper, workspace = await _prompt_targets(session, view, arguments or {})
        text = skill_prompts.prompt_text(
            view, paper=(paper.title, str(paper.id)) if paper is not None else None, workspace=workspace
        )
        return GetPromptResult(
            description=view.description or view.label,
            messages=[PromptMessage(role="user", content=TextContent(type="text", text=text))],
        )

    async def call_tool(self, name: str, arguments: dict[str, Any], context=None):
        """Lists every tool call in the activity log (M36). While the owner has turned changes off, a tool that
        changes the library (any tool not annotated READ_ONLY) is refused before it runs; reads always run."""
        tool = self._tool_manager.get_tool(name)
        is_write = tool is not None and mcp_activity.writes(name, arguments, read_only=_is_read_only(tool))
        if is_write and not await _changes_allowed():
            await _log(name, arguments, "writes_disabled", 0, True)
            return CallToolResult(
                content=[TextContent(type="text", text=json.dumps(WRITES_DISABLED))],
                structured_content=WRITES_DISABLED,
                is_error=True,
            )
        started = time.perf_counter()
        try:
            with actor.acting_as("claude"):  # the history says Claude made these changes (M42.1)
                response = await super().call_tool(name, arguments, context)
        except Exception:
            await _log(name, arguments, "failed", int((time.perf_counter() - started) * 1000), is_write)
            raise
        await _log(name, arguments, _outcome(response), int((time.perf_counter() - started) * 1000), is_write)
        return response


# ponytail: the embedding model loads on the first search (seconds). Warm it up in a lifespan if a first search
# times out in Claude Desktop.
mcp = PaperLabMCP(
    "paperlab",
    instructions=(
        "PaperLab is the owner's research library. Learn workspace names with list_workspaces. "
        "Library: search_library, novelty_check, get_paper, read_pages, related_papers, list_papers; "
        "create_workspace makes a new one; add papers "
        "by DOI, arXiv ID or PDF link with add_paper (free copies only; add_papers takes up to 50 at once), "
        "or upload_paper for a PDF you already hold, "
        "file them with add_paper_to_workspace and "
        "take them out with remove_paper_from_workspace; set_paper_doi fixes a paper's DOI and re-reads its metadata. "
        "Systematic search: start_search_run, then get_search_run until it finishes "
        "(stop_search_run ends one early; continue_search_run fetches the next results of a run that "
        "stopped, was cut short or paused; "
        "list_search_runs shows a workspace's runs); read results with list_hits, "
        "record the owner's screening with review_hits, pull papers in with import_hit, widen with snowball. "
        "After full-text reading, record set_eligibility; get_prisma gives the flow counts. "
        "Saved searches: create_saved_search runs a search on a schedule, list_saved_searches shows them and "
        "set_saved_search_enabled pauses or resumes one. "
        "Notes: list_notes reads them, create_note saves one on a passage it quotes exactly. "
        "What the owner gathered: paper_references lists a paper's references or citing works (in-library ones "
        "marked; it never fetches), list_datasets and get_dataset read captured tables, and saved_answers reads past "
        "chat answers (AI-written) with their sources. "
        "AI pre-screening: get_screening_criteria reads the question and criteria, set_screening_criteria saves them "
        "(ask the owner first; it clears the suggestions), run_prescreen starts it, stop_prescreen stops it, "
        "get_screening_suggestions reads the results and accept_suggestions "
        "accepts some. Claims: verify_claim and verify_claims check a claim against the papers it cites, with a "
        "quote as evidence. Evidence cards: generate_evidence_card starts one (about a minute per paper), "
        "get_evidence_card reads it, list_evidence_cards shows a workspace's cards. "
        "recheck_free_copies looks again for free PDFs of a workspace's papers saved without one. "
        "Older hits: enrich_hits fills their peer-review and published-version data and missing abstracts, "
        "in the background; enrich_papers does the same for library papers that are the arXiv copy of a published "
        "paper (venue, DOI, peer review). "
        "Tags: list_tags shows a workspace's tags with counts and coverage, tag_papers / untag_papers label papers in "
        "bulk by id or DOI, rename_tag and delete_tag manage them; list_papers, search_library, export_citations, "
        "list_evidence_cards and list_notes take tags=[…] to scope to them; review_hits, "
        "accept_suggestions and import_hit "
        "take tags=[…] to label hits as they are screened, and the paper keeps them once imported. "
        "Citations: export_citations gives a workspace's papers as BibTeX, RIS, CSL-JSON or APA 7; "
        "import_citations brings in a Zotero export (poll a big one with its job_id). "
        "An AI suggestion on a hit is a suggestion, never a decision; only review_hits and "
        "accept_suggestions record one, so ask the owner first. "
        "Writing studio: list_manuscripts, list_manuscript_templates, create_manuscript, list_manuscript_files, "
        "read_manuscript_file, then "
        "create/write/edit/rename/delete files (each write keeps an earlier version the owner can restore; pass the "
        "`base` you read), create_manuscript_blueprint (starts blueprint.json, never overwrites), "
        "add_manuscript_figure, "
        "check_manuscript, check_dois, start_draft_review, get_draft_review, "
        "cancel_draft_review, "
        "get/set_manuscript_checklist, compile_manuscript "
        "then get_compile_result, start_manuscript_review, get_manuscript_review, cancel_manuscript_review_all, "
        "read_manuscript_pdf_text. "
        "The owner's PaperLab skills are offered as prompts: each frames a task (for example checking an evaluation) "
        "for one paper or one workspace."
    ),
)
sessions = SessionLocal  # tests point this at their rolled-back session
READ_ONLY = ToolAnnotations(read_only_hint=True)
DESTRUCTIVE = ToolAnnotations(destructive_hint=True)


def recoverable(tool):
    """Turns a DomainError into an is_error result: {"error": code, **details}. The code is the error's message when
    that is one (e.g. unknown_workspace), else its kind, with the message as "detail"."""

    @functools.wraps(tool)
    async def call(*args, **kwargs):
        try:
            return await tool(*args, **kwargs)
        except DomainError as exc:
            code = error_code(exc)
            error = {"error": code, **exc.details}
            if code != str(exc):
                error = {"error": code, "detail": str(exc), **exc.details}
            return CallToolResult(
                content=[TextContent(type="text", text=json.dumps(error, default=lambda o: o.isoformat()))],
                structured_content=error,
                is_error=True,
            )

    return call


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def search_library(
    query: str, workspace: str | None = None, tags: list[str] | None = None, match: Literal["any", "all"] = "any",
    paper_id: uuid.UUID | None = None, doi: str | None = None, limit: int = library.SEARCH_K,
) -> list[library.Passage]:
    """Passages from the owner's papers that best match `query`, best first (at most 3 from one paper). Leave out
    `workspace` to search the whole library, or give a workspace's exact name; an unknown name answers with the
    names that exist. Give `paper_id` or `doi` to search one paper only, with no per-paper limit, and `limit` (1 to 50,
    default 8) for how many passages. A passage a preprint and its published copy both hold comes once, with `also_in`
    naming the other copy. Give `tags` (needs a workspace) to search only papers carrying any of them (`match` "any") or
    all of them ("all"); this keeps the answer small. Until the owner downloads the search model, it answers
    search_not_set_up with a sentence to pass on. While search is being rebuilt with a new source, it answers
    search_rebuilding with how far it got (done of total papers): try again when it finishes. Each passage says what
    its paper is: `source_type` (journal_article, proceedings, book, chapter, preprint, magazine, thesis, other, or
    null), `peer_reviewed` (true, false or unknown: a heuristic) and `evidence_access` (full_text, abstract or
    metadata): weigh the evidence by them. A passage with `from_abstract` true is the paper's abstract (the paper
    has no PDF yet): cite it as the abstract, never by a page."""
    async with sessions() as session:
        return await library.search(
            session, query, workspace, library.SearchFilter(tags, match, paper_id, doi), limit=limit
        )


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def novelty_check(text: str, workspace: str | None = None) -> novelty.NoveltyReport:
    """Use this to ask "has this been done?" about an idea or an abstract (up to 6000 characters). Gives the 10 papers
    in the owner's library closest to `text`, closest first, each with its best passage, its page (null for an
    abstract), and a label: "very close", "related" or "distant". Leave out `workspace` for the whole library, or give
    a workspace's exact name. It only covers the owner's own library, so finding nothing close is weak evidence that
    an idea is new: say so when you report it, and never call an idea novel on this alone. Errors are the same as
    search_library's (search_not_set_up, search_rebuilding, unknown_workspace, ...), plus text_too_long."""
    async with sessions() as session:
        return await novelty.check(session, text, workspace)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_paper(paper_id: uuid.UUID) -> library.PaperCard:
    """A paper's details, its section outline with start pages, its workspaces, and every note on it. reading_pass is
    how many of Keshav's three passes the owner has finished (0–3), and triage their keep / later / drop decision, or
    null. Only the owner sets them. Each note has a provenance: `human` is the owner's own writing; `llm` and
    `llm_edited` were written by an AI. `source_type`, `peer_reviewed` (true, false or unknown) and `evidence_access`
    (full_text, abstract or metadata: how much of the paper PaperLab holds) say what kind of source it is;
    `published_doi` and `published_venue` are a preprint's published version, when known."""
    async with sessions() as session:
        return await library.paper_card(session, paper_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def read_pages(paper_id: uuid.UUID, page: int, pages: int = 1) -> library.PagesRead:
    """Use this to read around a search_library hit, or a whole section from its start page in get_paper's outline.
    Gives a paper's passages on `page` and the `pages` - 1 after it (1 to 10), in reading order, with their sections.
    Long results stop early: go on from `next_page`, which is null at the end of the paper."""
    async with sessions() as session:
        return await library.read_pages(session, paper_id, page, pages)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def related_papers(paper_id: uuid.UUID, hops: int = 1) -> list[graph.Related]:
    """Library papers connected to this one within `hops` links (1 to 3), nearest first. `via` says how: same_workspace,
    co_anchored (a note on both), co_authored, shares_topic, cites (this paper cites it), cited_by (it cites this
    paper), similar (one is among the other's three closest by content) or manual (the owner linked them by hand).
    `similar` counts for the first hop only; further hops follow the links someone made. While search is being
    rebuilt with a new source, similar links only the papers already embedded again."""
    async with sessions() as session:
        return await graph.related(session, paper_id, hops)


@mcp.tool()
@recoverable
async def create_note(body: str, paper_id: uuid.UUID, quoted_text: str) -> notes.NoteView:
    """Save a note on a paper, anchored on `quoted_text`. Copy quoted_text exactly from one passage search_library
    returned for this paper, long enough to occur only once. For a passage marked from_abstract, quote from the abstract
    itself, not the title that starts the passage. The note is shown to the owner as written by AI."""
    async with sessions() as session:
        return await ai_notes.create_llm_note(session, paper_id, body, quoted_text)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_workspaces() -> list[workspaces.WorkspaceView]:
    """Use first, to learn the exact workspace names every other tool takes. Each has its paper and note counts."""
    async with sessions() as session:
        return await workspaces.list_workspaces(session)


@mcp.tool()
@recoverable
async def create_workspace(name: str, description: str | None = None) -> workspaces.WorkspaceView:
    """Use when starting a new research topic: makes an empty workspace (name up to 80 characters)."""
    async with sessions() as session:
        return await workspaces.create(session, name, description)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_papers(
    workspace: str, tags: list[str] | None = None, match: Literal["any", "all"] = "any", full_text: bool | None = None
) -> list[pipeline.PaperOut]:
    """Use to see which papers a workspace holds and whether each finished ingesting (status `ready`), newest first.
    Give `tags` to keep only papers carrying any of them (`match` "any") or all of them ("all"); an unknown tag is
    an error that lists the workspace's tags. `full_text` false keeps only the papers without their full text
    (abstract or metadata only), true only those with it."""
    async with sessions() as session:
        return await pipeline.list_papers(session, workspace, tags, match, full_text)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_tags(workspace: str) -> list[pipeline.tags.TagSummary]:
    """Use to see a workspace's tags (labels inside this one workspace, e.g. one per research question). Each has its
    paper count and coverage: peer-reviewed / preprint / unknown, and full text / abstract / metadata only."""
    async with sessions() as session:
        return await pipeline.list_tags(session, workspace)


@mcp.tool()
@recoverable
async def tag_papers(
    workspace: str, tag: str, paper_ids: list[uuid.UUID] | None = None, dois: list[str] | None = None
) -> pipeline.tags.TagResult:
    """Use to label papers of a workspace with a tag, by paper id and/or DOI (up to 5000). The tag is created when
    missing (name 1-64 characters, case-insensitive). It never adds papers to the workspace: papers that are not in
    it come back in `skipped`, so use add_paper_to_workspace first. Tagging twice is harmless (`unchanged`)."""
    async with sessions() as session:
        return await pipeline.tag_papers(session, workspace, tag, paper_ids, dois)


@mcp.tool()
@recoverable
async def untag_papers(
    workspace: str, tag: str, paper_ids: list[uuid.UUID] | None = None, dois: list[str] | None = None
) -> pipeline.tags.TagResult:
    """Use to take a tag off papers of a workspace, by paper id and/or DOI. The papers and the tag stay."""
    async with sessions() as session:
        return await pipeline.untag_papers(session, workspace, tag, paper_ids, dois)


@mcp.tool()
@recoverable
async def rename_tag(workspace: str, tag: str, new_name: str) -> pipeline.TagRenamed:
    """Use to rename a tag of a workspace (a change of case alone is fine). An existing name is a conflict."""
    async with sessions() as session:
        return await pipeline.rename_tag(session, workspace, tag, new_name)


@mcp.tool()
@recoverable
async def delete_tag(workspace: str, tag: str) -> pipeline.TagDeleted:
    """Use to delete a tag from a workspace. Deleting a tag never deletes papers; `papers` says how many carried it."""
    async with sessions() as session:
        return await pipeline.delete_tag(session, workspace, tag)


@mcp.tool()
@recoverable
async def add_paper_to_workspace(workspace: str, paper_id: uuid.UUID) -> pipeline.PaperOut:
    """Use to file a paper already in the library into a workspace. Adding it twice is harmless."""
    async with sessions() as session:
        return await pipeline.add_paper_to_workspace(session, workspace, paper_id)


@mcp.tool()
@recoverable
async def remove_paper_from_workspace(workspace: str, paper_id: uuid.UUID) -> pipeline.Removed:
    """Use to take a paper out of a workspace. The paper and its notes stay in the library."""
    async with sessions() as session:
        return await pipeline.remove_paper_from_workspace(session, workspace, paper_id)


@mcp.tool()
@recoverable
async def set_paper_doi(paper_id: uuid.UUID, doi: str) -> pipeline.PaperOut:
    """Use to attach the right DOI to a library paper that has none or a wrong one (an uploaded PDF whose lookup found
    nothing, say). The DOI is saved as the owner's own correction, so enrichment never replaces it, and a paper with a
    PDF is re-ingested: it is `uploaded` again and reaches `ready` in a minute or so with the year, venue, source type
    and peer review that DOI gives (get_paper shows them). The paper keeps its id, notes and workspaces. Errors:
    not_found, gone (merged into another paper), invalid_input (not a DOI), doi_taken (another paper holds it: that
    paper may be this one's copy)."""
    async with sessions() as session:
        return await pipeline.set_paper_doi(session, paper_id, doi)


@mcp.tool()
@recoverable
async def add_paper(
    identifier: str, workspace: str | None = None, save_without_pdf: bool = False
) -> pipeline_add.AddPaperResult:
    """Use to bring one paper into the library by DOI, arXiv ID or a direct PDF link (free copies only). Returns
    `queued` (ingesting now), `ingested` (already in the library and ready) or `no_free_pdf` with its landing page,
    `tried` (each PDF URL tried and why it failed; a `queued` link that fell back to its DOI carries it too) and
    `free_copies` (repository pages that may hold a free copy). `tried` also lists the Unpaywall lookup. `busy`,
    `error: …` and HTTP 408/425/429/5xx mean a source couldn't answer now, not that no copy exists: those entries are
    repeated in `temporary_failures`, and a saved paper is then tried again by itself (`retry_scheduled`).
    Give `workspace` to file it there too. Nothing is saved without a PDF unless you pass save_without_pdf=True:
    then a DOI or arXiv ID with no free copy is saved by its details (title, authors, abstract) and answers
    `saved_without_pdf` with its paper_id (plus `tried` and `free_copies`); its abstract is searchable, its full
    text is not. Adding a paper that was saved this way again looks for a free copy and attaches it (`queued`);
    with none found it answers `already_in_library` with a note, `tried` and `free_copies`."""
    async with sessions() as session:
        return await pipeline_add.add_paper(session, identifier, workspace, save_without_pdf)


@mcp.tool()
@recoverable
async def upload_paper(
    workspace: str, filename: str, pdf_base64: str, doi: str | None = None, tags: list[str] | None = None
) -> pipeline_add.AddPaperResult:
    """Use to add a PDF you already have (base64 with no line breaks, at most 30 MB) to a workspace; it is ingested
    like an upload in the app. Give doi if you know it, so a paper already in the library is reused instead of
    copied; a paper saved without a PDF gets this PDF attached (`queued`)."""
    async with sessions() as session:
        return await pipeline_upload.upload_paper(session, workspace, filename, pdf_base64, doi, tags)


@mcp.tool()
@recoverable
async def add_papers(
    identifiers: list[str], workspace: str | None = None, save_without_pdf: bool = False
) -> list[pipeline_add.AddPapersItem]:
    """Use to bring up to 50 papers into the library at once by DOI, arXiv ID or direct PDF link (free copies only).
    Each item reports its own `status` (as add_paper, with `tried` and `free_copies` when no free PDF was found)
    or `error` (the code add_paper would return), so one bad identifier does not stop the rest. Repeated
    identifiers are added once. Give `workspace` to file them there too; an unknown workspace fails
    the whole call. Use add_paper for a single identifier. save_without_pdf=True saves an identifier with no
    free copy by its details instead (status `saved_without_pdf`), as add_paper does; the default saves nothing."""
    async with sessions() as session:
        return await pipeline_add.add_papers(session, identifiers, workspace, save_without_pdf)


@mcp.tool()
@recoverable
async def recheck_free_copies(
    workspace: str, tags: list[str] | None = None, match: Literal["any", "all"] = "any"
) -> pipeline_search.RecheckQueued:
    """Use to look again for free copies of a workspace's papers saved without a PDF, optionally only those with these
    tags. Runs in the background, up to 200 papers a call (`left` says how many wait for the next). A found copy is
    attached and ingested; list_papers then shows has_pdf and pdf_check_result (found, none, temporary, error)."""
    async with sessions() as session:
        return await pipeline_search.recheck_free_copies(session, workspace, tags, match)


@mcp.tool()
@recoverable
async def import_citations(
    path_or_text: str | None = None,
    workspace: str | None = None,
    fetch_free_pdfs: bool = True,
    job_id: str | None = None,
    save_without_pdf: bool = False,
) -> citations_import_run.ImportProgressOut:
    """Use to import a Zotero export into the library, without duplicates. `path_or_text` is the path of a BibTeX,
    RIS or CSL-JSON file (20 MB at most) or of a Zotero "export with files" zip (200 MB) that the PaperLab server can
    read (it runs in Docker, so a file on the owner's computer is usually not visible: pass the file's text instead),
    or the text of a references file. Give `workspace` (its exact name) to file the papers there too.
    An entry gets a PDF from the zip, else a free copy. By default, for each entry without a PDF in the zip,
    PaperLab contacts free-copy sources (Unpaywall, arXiv, …) by its DOI or arXiv ID, as add_paper does; give
    fetch_free_pdfs=False to contact none. An entry left without a PDF is listed in `needs_pdf` with its whole
    reference and what was tried, and nothing is created for it, unless you pass save_without_pdf=True: then it
    is saved from its Zotero details with its notes and tags (counted in `saved_without_pdf`; its abstract is
    searchable, its full text is not). A small import that doesn't fetch answers `state` finished with `result`;
    otherwise it runs in the background (`state` queued, with `job_id`): call again with only `job_id` to read its
    progress until it is finished, failed, restarted or expired (polling changes nothing). `unavailable` means the
    progress can't be read just now; ask again."""
    if job_id is not None:
        return await citations_import_run.poll(job_id, path_or_text)
    async with sessions() as session:
        return await citations_import_run.start_from(
            session, path_or_text, workspace, fetch_free_pdfs, save_without_pdf
        )


@mcp.tool()
@recoverable
async def start_search_run(
    workspace: str,
    query: str,
    sources: list[str] | None = None,
    year_from: int | None = None,
    year_to: int | None = None,
) -> pipeline_search.SearchRunOut:
    """Use to search the paper sources for a topic and collect every result into the workspace's hits for screening.
    Runs in the background; poll get_search_run. `sources` defaults to the ones turned on in Settings. Give
    year_from/year_to to keep only papers published in that range (undated ones stay). `warnings` names sources that
    will return nothing as they are set up (off, or needing an API key), before you wait for the run."""
    async with sessions() as session:
        return await pipeline_search.start_search_run(session, workspace, query, sources, year_from, year_to)


@mcp.tool()
@recoverable
async def find_through_citations(workspace: str, references: str | None = None) -> pipeline_search.SearchRunOut:
    """Use to find papers a keyword search misses: those linked by citation to the papers already in the workspace
    and the results marked relevant (the seeds; at least two). Asks OpenAlex for what the seeds cite and what cites
    them, keeps the 300 papers linked to the most seeds, and stores them as hits (source_method citation_graph,
    graph_links = how many seeds each links to). Runs in the background; poll get_search_run, then list_hits with
    best_first=true: links raise a hit's place. Give `references` (DOIs or a .bib as text, at least two DOIs) to
    start from someone else's reading list instead: its papers become hits too, and graph_links stays empty."""
    async with sessions() as session:
        return await pipeline_search.find_through_citations(session, workspace, references)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_search_run(run_id: uuid.UUID) -> pipeline_search.SearchRunOut:
    """Use to check a search run. `outcome` says whether the search reached its sources: complete (all ran dry) or
    partial; report a run's coverage from this, not from `status`, where exhausted only means the job ended.
    source_results gives each source's state (complete, paused, cooling_down, gave_up, disabled, fetching), raw_count,
    new_hits, last_error and a reason; failed_sources names those that stopped answering, and prescreen counts how many
    hits a model judged. stats_json.per_source_error holds each source's last error, even for one that recovered."""
    async with sessions() as session:
        return await pipeline_search.get_search_run(session, run_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_search_runs(workspace: str, limit: int = 20) -> list[pipeline_search.SearchRunSummary]:
    """Use to see a workspace's search runs, newest first: status, query, sources, per-source result counts and
    how many hits each run added. Pass a run's id to get_search_run for full stats or to list_hits/run_prescreen
    to scope them. Each run has the same outcome, source_results, failed_sources, hit_count and prescreen as
    get_search_run; status exhausted only means the job ended, so report coverage from outcome."""
    async with sessions() as session:
        return await pipeline_search.list_search_runs(session, workspace, limit)


@mcp.tool()
@recoverable
async def stop_search_run(run_id: uuid.UUID) -> pipeline_search.SearchRunOut:
    """Use to stop a running search early. Hits found so far stay."""
    async with sessions() as session:
        return await pipeline_search.stop_search_run(session, run_id)


@mcp.tool()
@recoverable
async def continue_search_run(run_id: uuid.UUID) -> pipeline_search.SearchRunOut:
    """Use to fetch the next results of a search run that stopped, was cut short or paused at 200 results per source per
    pass; hits it already found are never added twice. Refused with nothing_left_to_fetch (every source is finished),
    search_run_already_running or search_run_still_stopping (the last pass is still winding down; retry shortly)."""
    async with sessions() as session:
        return await pipeline_search.continue_search_run(session, run_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_hits(
    workspace: str,
    run_id: uuid.UUID | None = None,
    status: str | None = None,
    cursor: str | None = None,
    limit: int = 50,
    best_first: bool = False,
) -> pipeline_search.HitPage:
    """Use to read search results waiting for screening. Filter by run and by status (undecided, relevant,
    not_relevant, maybe); pass next_cursor back to page. Each hit shows source_type, peer_review, published_doi and
    published_venue to tell preprints from published work, venue_tier (1 top venue … 5 unranked) with venue_rank
    (the list behind it, e.g. "CORE A*", "JUFO 2"), query_match (false: it doesn't mention every part of the search),
    and may carry an AI suggestion — a suggestion only, never a decision. best_first=true lists first
    the hits that read most like the workspace's papers or are linked to them by citation, with small nudges for a full
    match, the venue tier and the AI score."""
    async with sessions() as session:
        filters = search_hits.HitFilters(stage1_status=status, run_id=run_id)
        return await pipeline_search.list_hits(session, workspace, filters, cursor, limit, best_first)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_screening_suggestions(
    workspace: str,
    run_id: uuid.UUID | None = None,
    min_relevance: int | None = None,
    cursor: str | None = None,
) -> pipeline_search.HitPage:
    """Use to read the AI's suggestions on undecided hits, best score first. min_relevance (1 to 5) hides weaker
    ones; pass next_cursor back to page. Hits carry source_type, peer_review, published_doi and published_venue.
    These are suggestions only; nothing here is a decision."""
    async with sessions() as session:
        return await pipeline_search.get_screening_suggestions(session, workspace, run_id, min_relevance, cursor)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_screening_criteria(workspace: str) -> pipeline_search.ScreeningStateOut:
    """Use to read a workspace's research question, inclusion criteria and exclusion criteria, which AI
    pre-screening judges every hit against, before drafting or checking them."""
    async with sessions() as session:
        return await pipeline_search.get_screening_criteria(session, workspace)


@mcp.tool()
@recoverable
async def set_screening_criteria(
    workspace: str,
    research_question: Annotated[str | None, Field(max_length=4000)] = None,
    inclusion_criteria: Annotated[str | None, Field(max_length=4000)] = None,
    exclusion_criteria: Annotated[str | None, Field(max_length=4000)] = None,
) -> pipeline_search.ScreeningStateOut:
    """Use to save a workspace's research question, inclusion or exclusion criteria (up to 4000 characters each);
    only the fields given change and an empty or blank string clears one. Any change clears every stored AI
    suggestion, so run_prescreen again afterwards; refused (suggestions_running) while suggestions are being made.
    Ask the owner before calling."""
    async with sessions() as session:
        return await pipeline_search.set_screening_criteria(
            session, workspace, research_question, inclusion_criteria, exclusion_criteria
        )


@mcp.tool()
@recoverable
async def run_prescreen(
    workspace: str,
    run_id: uuid.UUID | None = None,
    confirm: bool = False,
    allow_remote: bool = False,
    run_ids: list[uuid.UUID] | None = None,
) -> pipeline_search.ScreeningStateOut:
    """Use to have the default model suggest include, exclude or unsure for each undecided hit. It runs in the
    background. Without run_id it covers every undecided hit in the workspace; above 500 queued hits it is refused
    with prescreen_needs_confirm and the count, so ask the owner, then call again with confirm=true. A remote model
    is refused with remote_model_needs_confirm, naming the model and the host that would receive the abstracts;
    confirm=true never lifts that. A remote default model is refused unless the owner agreed and you pass
    allow_remote=true. run_ids queues several runs as one job (not together with run_id); above 500 queued
    hits it needs confirm too. Suggestions are never decisions."""
    async with sessions() as session:
        return await pipeline_search.run_prescreen(session, workspace, run_id, confirm, allow_remote, run_ids)


@mcp.tool()
@recoverable
async def enrich_hits(workspace: str, run_id: uuid.UUID | None = None) -> pipeline_search.EnrichQueued:
    """Use to fill peer-review and published-version data for hits found before this existed. It runs in the
    background (a few seconds per 500 hits, longer when Semantic Scholar is busy); read the results with
    list_hits. It also fills abstracts that are missing. `queued` is how many hits' papers have not been asked
    about yet: call again later. A count above 0 can mean a job is still running (`already_running` is true and a
    second call starts nothing), a rate-limited stop or a failed chunk. A hit Semantic Scholar couldn't fill is
    asked once only. Hits whose 'no abstract' suggestion is now out of date are cleared (`suggestions_cleared`), so
    run_prescreen picks them up again.
    With Semantic Scholar turned off in Settings nothing is queued (`s2_off`)."""
    async with sessions() as session:
        return await pipeline_search.enrich_hits(session, workspace, run_id)


@mcp.tool()
@recoverable
async def enrich_papers(workspace: str) -> pipeline_search.EnrichPapersQueued:
    """Use to find out whether papers in a workspace that are the arXiv copy of a published paper (an ICML or EMNLP
    paper, say) were published, and where. It asks Semantic Scholar in the background. For an arXiv copy
    (or a paper whose source type is preprint) it fills published_venue and published_doi, and sets peer_reviewed to
    true when the published version is peer-reviewed; it never sets peer_reviewed to false, and sets published_*
    on no other paper. Any paper gets an empty source_type or an unknown peer_reviewed filled. Shown by get_paper,
    list_papers and search_library. A paper's own DOI, venue and files are never changed, and anything the owner
    edited by hand is kept, even peer_reviewed (a hand-set source_type also keeps it).
    Only runs when called; each paper is asked once. `queued` is how many papers have not been asked yet: call
    again later to
    see what is left. A count above 0 can mean a job is still running
    (`already_running` is true and a second call starts nothing) or a rate-limited stop. With Semantic Scholar
    turned off in Settings nothing is queued (`s2_off`)."""
    async with sessions() as session:
        return await pipeline_search.enrich_papers(session, workspace)


@mcp.tool()
@recoverable
async def stop_prescreen(workspace: str) -> pipeline_search.ScreeningStateOut:
    """Use to stop AI pre-screening that is running in a workspace. Suggestions made so far stay; a second call on
    one that is stuck stopping resets it."""
    async with sessions() as session:
        return await pipeline_search.stop_prescreen(session, workspace)


@mcp.tool()
@recoverable
async def accept_suggestions(
    workspace: str, hit_ids: list[uuid.UUID], tags: list[str] | None = None
) -> screening.AcceptResult:
    """Use to record the owner's decision on hits by accepting their suggestions (include becomes relevant,
    exclude becomes not_relevant with its reason). Hits with no suggestion, unsure ones, already decided ones
    and ones not in the workspace are skipped. `tags` label the accepted hits (created when missing) and move onto
    each paper when it is imported.
    Ask the owner before calling."""
    async with sessions() as session:
        return await pipeline_search.accept_suggestions(session, workspace, hit_ids, tags)


@mcp.tool()
@recoverable
async def review_hits(
    workspace: str,
    hit_ids: list[uuid.UUID],
    decision: str,
    reason: str | None = None,
    tags: list[str] | None = None,
) -> pipeline_search.ReviewResult:
    """Use to record the owner's title/abstract screening decision on hits: relevant, not_relevant (needs a reason:
    wrong_topic, wrong_study_type, duplicate, language, inaccessible, other) or maybe. `tags` label the hits
    (created when missing) and move onto each paper when it is imported, e.g. its research question."""
    async with sessions() as session:
        return await pipeline_search.review_hits(session, workspace, hit_ids, decision, reason, tags)


@mcp.tool()
@recoverable
async def import_hit(
    workspace: str, hit_id: uuid.UUID, tags: list[str] | None = None
) -> hit_import.ImportResult:
    """Use to pull a screened hit into the library: downloads its free PDF and starts ingesting. failed=1 means no
    free copy was found; imported=0, failed=0 means it was already imported. A paper already saved without a PDF
    gets the free copy attached; with none found the hit waits for a PDF. `tags` label the paper (created when
    missing)."""
    async with sessions() as session:
        return await pipeline_search.import_hit(session, workspace, hit_id, tags)


@mcp.tool()
@recoverable
async def snowball(
    workspace: str, seed_paper_ids: list[uuid.UUID], direction: str
) -> snowball_run.SnowballResult:
    """Use to find papers a workspace's seed papers cite (backward), are cited by (forward) or both, one hop via
    OpenAlex and Semantic Scholar. New ones land in the hits for screening."""
    async with sessions() as session:
        return await pipeline_search.snowball(session, workspace, seed_paper_ids, direction)


@mcp.tool()
@recoverable
async def set_eligibility(
    workspace: str, paper_id: uuid.UUID, run_id: uuid.UUID, verdict: str, reason: str | None = None
) -> pipeline_search.EligibilityView:
    """Use after reading an imported paper's full text to record the owner's stage-2 verdict for a run: include or
    exclude (give the reason)."""
    async with sessions() as session:
        return await pipeline_search.set_eligibility(session, workspace, paper_id, run_id, verdict, reason)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_prisma(workspace: str, run_id: uuid.UUID | None = None) -> pipeline_search.prisma_export.PrismaExport:
    """Use to get the PRISMA flow counts for one run, or for the whole workspace when run_id is left out. Counts
    only the owner's decisions."""
    async with sessions() as session:
        return await pipeline_search.get_prisma(session, workspace, run_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_notes(
    workspace: str | None = None,
    paper_id: uuid.UUID | None = None,
    author: str = "all",
    tags: list[str] | None = None,
    match: Literal["any", "all"] = "any",
) -> list[pipeline.LabelledNote]:
    """Use to read what has been noted on a workspace's papers or on one paper: give exactly one of workspace or
    paper_id. author: you (the owner's), ai (written by a model, including ones the owner edited, labelled AI · edited)
    or all. With a workspace, `tags` keeps notes on papers carrying any (`match` "any") or all ("all") of them."""
    async with sessions() as session:
        return await pipeline.list_notes(session, workspace, paper_id, author, tags, match)


@mcp.tool()
@recoverable
async def create_saved_search(
    workspace: str,
    query: str,
    schedule: str = "daily",
    time: str | None = "02:00",
    weekday: int | None = None,
    cron: str | None = None,
    sources: list[str] | None = None,
    year_from: int | None = None,
    year_to: int | None = None,
    timezone: str = "UTC",
) -> pipeline.saved_searches.SavedSearchView:
    """Use to make a search run by itself on a schedule (overnight, weekly...): daily or weekly at HH:MM (weekday
    0 = Sunday), or a cron expression. Pass the owner's IANA time zone (e.g. Europe/Berlin); otherwise times are UTC.
    New hits land in the workspace for screening; PaperLab must be running at that time."""
    async with sessions() as session:
        request = pipeline.SavedSearchRequest(
            query, schedule, time, weekday, cron, sources, year_from, year_to, timezone
        )
        return await pipeline.create_saved_search(session, workspace, request)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_saved_searches(workspace: str) -> list[pipeline.saved_searches.SavedSearchView]:
    """Use to see a workspace's scheduled searches with their last and next run and any error."""
    async with sessions() as session:
        return await pipeline.list_saved_searches(session, workspace)


@mcp.tool()
@recoverable
async def set_saved_search_enabled(
    saved_search_id: uuid.UUID, enabled: bool
) -> pipeline.saved_searches.SavedSearchView:
    """Use to pause or resume a scheduled search."""
    async with sessions() as session:
        return await pipeline.set_saved_search_enabled(session, saved_search_id, enabled)


@mcp.tool()
@recoverable
async def verify_claim(
    claim: str,
    paper_id: uuid.UUID | None = None,
    doi: str | None = None,
    quoted_text: str | None = None,
    save: bool = False,
    allow_remote: bool = False,
) -> pipeline.claims.ClaimCheck:
    """Use to check whether a paper in the library supports a claim before you write it: give exactly one of
    paper_id or doi, and quoted_text if the claim quotes the paper. The verdict is an AI judgement backed by a quote
    from the paper; evidence_level tells how much text was available (full_text, abstract_only or metadata_only),
    and cannot_verify means there was no text to check, never a guess. confidence=low means the quote couldn't be
    found in the paper (or none was given): tell the owner the verdict is unconfirmed and show no quote as evidence.
    A model that is briefly busy is retried with backoff before this answers model_unavailable. `model` is the one
    configured; `answered_by` is the one that answered, when a router names it (else the same).
    If quote_page_start is set, the quote begins on that page: cite pages quote_page_start-quote_page.
    save=true keeps the check as an AI note on
    the paper. A remote default model is refused unless the owner agreed and you pass allow_remote=true."""
    async with sessions() as session:
        target = pipeline.claims.ClaimTarget(paper_id, doi, quoted_text)
        return await pipeline.verify_claim(session, claim, target, save, allow_remote)


@mcp.tool()
@recoverable
async def verify_claims(
    text: str, workspace: str | None = None, save: bool = False, allow_remote: bool = False
) -> list[claims_batch.ClaimItem]:
    """Use to check a note or a pasted paragraph: every citation (a DOI or author-year) is checked against the matching
    library paper, its claim being the sentence, list item or table row that carries it; markdown is fine. Send the
    whole note: its reference list is never checked, but its DOIs are used to find the cited papers. A citation it
    can't match is reported, never guessed; one a year away from the only matching paper matches with warning
    year_mismatch; a sentence that only points to another note is not_a_claim. An author-year citation that the
    reference list names but the library lacks is paper_not_in_library, with that entry's DOI (add the paper, or fix
    the note if it's citation_not_found). When one or more papers outside the given workspace match, the citation is
    paper_not_in_workspace: the paper is already in the library, so add it to the workspace (candidates names it) or
    rerun without workspace. For ambiguous_citation, candidates lists the papers it could mean; don't guess.
    A secondary citation ("X, 2012, as cited in Y, 2025", or "(quoted in Y, 2025)") is checked
    against Y, the source read; `via` names X. Up to 30 citations per call: send a note with more in parts of at most
    30, each with the reference list appended. Verdicts are AI judgements backed by quotes; confidence=low means the
    quote couldn't be found in the paper (or none was given): tell the owner the verdict is unconfirmed and show no
    quote as evidence.
    If quote_page_start is set, the quote begins on that page: cite pages quote_page_start-quote_page.
    save=true keeps each as an AI note. A remote default model is refused unless the owner agreed
    and you pass allow_remote=true."""
    async with sessions() as session:
        return await pipeline.verify_claims(session, text, workspace, save, allow_remote)


@mcp.tool()
@recoverable
async def generate_evidence_card(
    paper_id: uuid.UUID, regenerate: bool = False, confirm: bool = False, allow_remote: bool = False
) -> evidence_card_views.CardSummary:
    """Use to build an evidence card for a library paper: research question, design, sample, findings, effect sizes
    and the limitations its authors state. It starts the job and returns at once with status generating; generation
    takes about a minute per paper, so poll get_evidence_card until the status is ready or failed. A paper with no PDF
    yet is refused with needs_full_text ("This paper has no PDF yet."). regenerate=true replaces a ready card; an
    edited card also needs confirm=true, so ask the owner first. A remote default
    model is refused unless the owner agreed and you pass allow_remote=true."""
    async with sessions() as session:
        return await pipeline.generate_evidence_card(session, paper_id, regenerate, confirm, allow_remote)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_evidence_card(paper_id: uuid.UUID) -> evidence_card_views.CardSummary:
    """Use to read a paper's evidence card, or to poll one that is generating (status generating, ready or failed).
    Every value is backed by a quote from the paper with its page, and items the paper's text could not back are left
    out: left_out counts them per field, so never fill them in. provenance llm_edited means the owner changed some
    values:
    items flagged edited hold the owner's values, not the model's. Answers card_not_found when no card was started."""
    async with sessions() as session:
        return await pipeline.get_evidence_card(session, paper_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_evidence_cards(
    workspace: str, tags: list[str] | None = None, match: Literal["any", "all"] = "any"
) -> list[pipeline.EvidenceRow]:
    """Use to compare a workspace's papers: one row per paper (title, year, first author) with its evidence card, or
    no card yet. Every value is backed by a quote with its page, and unsupported items are left out (counted in
    left_out). Values flagged edited are the owner's, not the model's. `tags` keeps only papers carrying any
    (`match` "any") or all ("all") of them."""
    async with sessions() as session:
        return await pipeline.list_evidence_cards(session, workspace, tags, match)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def export_citations(
    workspace: str, format: str = "bibtex", tags: list[str] | None = None, match: Literal["any", "all"] = "any"
) -> pipeline.CitationExport:
    """Use to cite a workspace's papers in a manuscript: format is bibtex, ris, csljson, apa (plain text) or apa-html
    (APA 7 with italics). `tags` cites only papers carrying any (`match` "any") or all ("all") of them. Returns
    {"format", "count", "text"}; text is ready to paste or save to a file."""
    async with sessions() as session:
        return await pipeline.export_citations_as(session, workspace, format, tags, match)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def paper_references(
    paper_id: uuid.UUID, direction: Literal["references", "citing"] = "references"
) -> mcp_reads.ReferencesOut:
    """Use to see a library paper's references ("references") or the works that cite it ("citing"), ranked for this
    library, at most 100 rows (`truncated` and `total` say when there are more). `in_library` marks the ones the owner
    already holds (`library_paper_id` is its id). `cocitation` counts library papers that share the reference. Nothing
    is fetched here: when `state` is "none" the listing was never fetched and `note` says so; "failed" comes with the
    `error`."""
    async with sessions() as session:
        return await mcp_reads.references_out(session, paper_id, direction)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_datasets(paper_id: uuid.UUID | None = None) -> list[mcp_reads.DatasetItem]:
    """Use to see the tables and numbers the owner captured from papers, or the owner's own data. Give `paper_id` for
    one paper's (in page order), or leave it out for all of them. `kind` is "table" (captured), "numbers" or "user"."""
    async with sessions() as session:
        return await mcp_reads.datasets_out(session, paper_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_dataset(dataset_id: uuid.UUID) -> mcp_reads.DatasetOut:
    """Use to read one captured table or the owner's data: its columns (name, unit), rows of cells (`raw` is the text
    as captured, `value` the number parsed from it, `origin` "extracted" or "human"), and the charts that use it. At
    most 200 rows; `truncated` says when there are more."""
    async with sessions() as session:
        return await mcp_reads.dataset_out(session, dataset_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def saved_answers(
    paper_id: uuid.UUID | None = None,
    workspace: str | None = None,
    offset: Annotated[int, Field(ge=0)] = 0,
) -> mcp_reads.AnswersOut:
    """Use to read the chat answers the owner saved on a paper, or in a workspace (give exactly one). They are AI
    text: every answer has `ai` true with its `model` and `skill_label`, so say so when you quote one. Newest first,
    20 at a time: pass `offset` to go on, `total` counts them all. Each source is a passage an answer cites, by the
    label its text uses ([C1]); `sources_missing` counts the ones a re-ingest replaced."""
    async with sessions() as session:
        return await mcp_reads.answers_out(session, paper_id=paper_id, workspace=workspace, offset=offset)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_manuscripts(workspace: str | None = None) -> list[manuscript_agent.ManuscriptSummary]:
    """Use to see the owner's writing-studio manuscripts (id, title, workspace, main file, compile status), all of
    them or only those of one workspace."""
    async with sessions() as session:
        return await manuscript_agent.list_manuscripts(session, workspace)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_manuscript_templates() -> list[manuscript_templates.TemplateSummary]:
    """Use to choose the `template` for create_manuscript: pass a `name`. Each one has `label`, `official` (true for a
    venue's own class, false for a generic layout), `provenance` (where its layout comes from), `page_limit` (the page
    limit the venue sets, null for none), `references_count` (true when the references count toward that limit) and
    `section_words` (each section id with its [min, max] word band, the length a section is planned to run; the
    blueprint's target_words copy these)."""
    return manuscript_templates.summaries()


@mcp.tool()
@recoverable
async def create_manuscript(
    title: str,
    template: Literal["article", "ieee", "acm", "lncs", "elsevier"] = "article",
    workspace: str | None = None,
) -> manuscript_agent.ManuscriptCreated:
    """Use to start a new manuscript from a template, optionally tied to a workspace (its papers become
    paperlab.bib). A manuscript is main.tex plus sections/*.tex; the result lists its files."""
    async with sessions() as session:
        return await manuscript_agent.create_manuscript(session, title, template, workspace)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def list_manuscript_files(manuscript_id: uuid.UUID) -> manuscript_agent.ManuscriptFiles:
    """Use to see a manuscript's files (path, size, kind, updated_at), never their text. A manuscript is main.tex
    plus sections/*.tex, so list its files before reading or writing."""
    async with sessions() as session:
        return await manuscript_agent.list_files(session, manuscript_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def read_manuscript_file(
    manuscript_id: uuid.UUID, path: str, start_line: int = 1, end_line: int | None = None
) -> manuscript_agent.FileText:
    """Use to read a text file of a manuscript, or a range of its lines. The result's updated_at is the `base` to
    pass when you change that file."""
    async with sessions() as session:
        return await manuscript_agent.read_file(session, manuscript_id, path, start_line, end_line)


@mcp.tool()
@recoverable
async def create_manuscript_blueprint(manuscript_id: uuid.UUID, reason: str | None = None) -> manuscript_agent.Written:
    """Use to start a manuscript's blueprint.json (its plan: title, contributions, notation and each section's word
    target, taken from the template's bands) when it has none. It never overwrites: with a blueprint already there it
    answers blueprint_exists, so edit that file instead. Optionally pass `reason`: one short line on why, shown next to
    this edit in History."""
    async with sessions() as session:
        return await manuscript_agent.create_blueprint(session, manuscript_id, reason)


@mcp.tool()
@recoverable
async def create_manuscript_file(
    manuscript_id: uuid.UUID, path: str, text: str, reason: str | None = None
) -> manuscript_agent.Written:
    """Use to add a new text file (for example sections/results.tex) to a manuscript; an existing path is refused
    with file_exists. Never write paperlab.bib: it is generated from the workspace's papers. Each write keeps an
    earlier version the owner can restore from History, marked as a Claude edit.
    Optionally pass `reason`: one short line on why, shown next to this edit in History."""
    async with sessions() as session:
        return await manuscript_agent.create_file(session, manuscript_id, path, text, reason)


@mcp.tool(annotations=DESTRUCTIVE)
@recoverable
async def write_manuscript_file(
    manuscript_id: uuid.UUID, path: str, text: str, base: manuscript_agent.Base, reason: str | None = None
) -> manuscript_agent.Written:
    """Use to replace a whole text file with new text; prefer edit_manuscript_file for a small change. Pass `base` =
    the updated_at you last read for that file; on file_changed the owner may be typing, so re-read before trying
    again. Never write paperlab.bib. Each write keeps an earlier version the owner can restore from History, marked
    as a Claude edit. The owner's own words are theirs: change only what was asked.
    Optionally pass `reason`: one short line on why, shown next to this edit in History."""
    async with sessions() as session:
        return await manuscript_agent.write_file(session, manuscript_id, path, text, base, reason)


@mcp.tool(annotations=DESTRUCTIVE)
@recoverable
async def edit_manuscript_file(
    manuscript_id: uuid.UUID,
    path: str,
    old_text: str,
    new_text: str,
    base: manuscript_agent.Base,
    reason: str | None = None,
) -> manuscript_agent.Written:
    """Use to change part of a text file: old_text must match exactly once (no_match or ambiguous_match otherwise);
    prefer this to write_manuscript_file for a small change. Pass `base` = the updated_at you last read; on
    file_changed re-read before trying again. Never edit paperlab.bib. Each write keeps an earlier version the owner
    can restore from History, marked as a Claude edit. Change only what was asked: the owner's own words are theirs.
    Optionally pass `reason`: one short line on why, shown next to this edit in History."""
    async with sessions() as session:
        return await manuscript_agent.edit_file(
            session, manuscript_id, path, manuscript_agent.TextEdit(old_text, new_text), base, reason
        )


@mcp.tool(annotations=DESTRUCTIVE)
@recoverable
async def rename_manuscript_file(
    manuscript_id: uuid.UUID, path: str, new_path: str, base: manuscript_agent.Base, reason: str | None = None
) -> manuscript_agent.Renamed:
    """Use to rename or move a text file (not the main file). Pass `base` = the updated_at you last read; on
    file_changed re-read before trying again. Each change keeps an earlier version the owner can restore from
    History, marked as a Claude edit. paperlab.bib is reserved.
    Optionally pass `reason`: one short line on why, shown next to this edit in History."""
    async with sessions() as session:
        return await manuscript_agent.rename_file(session, manuscript_id, path, new_path, base, reason)


@mcp.tool(annotations=DESTRUCTIVE)
@recoverable
async def delete_manuscript_file(
    manuscript_id: uuid.UUID, path: str, base: manuscript_agent.Base, reason: str | None = None
) -> manuscript_agent.Deleted:
    """Use to delete a text file, only when asked to. Pass `base` = the updated_at you last read; on file_changed
    re-read before trying again. The deletion keeps an earlier version the owner can restore from History, marked as
    a Claude edit. The owner's own words are theirs: change only what was asked.
    Optionally pass `reason`: one short line on why, shown next to this edit in History."""
    async with sessions() as session:
        return await manuscript_agent.delete_file(session, manuscript_id, path, base, reason)


@mcp.tool()
@recoverable
async def add_manuscript_figure(manuscript_id: uuid.UUID, path: str, data_base64: str) -> manuscript_agent.FigureAdded:
    """Use to add a figure (an image or PDF, base64) at a new path such as figures/plot.png; it never overwrites an
    existing file. Reference it from a .tex file with \\includegraphics."""
    async with sessions() as session:
        return await manuscript_agent.add_figure(session, manuscript_id, path, data_base64)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def check_manuscript(
    manuscript_id: uuid.UUID, checks: list[str] | None = None
) -> manuscript_agent_checks.CheckReport:
    """Use to run PaperLab's offline checks on a manuscript's source (today: cited keys that match nothing) and read
    every finding with file, line, message and a text-only fix_hint. Run it before compile_manuscript and after edits.
    Checks never block a compile and never edit text; fix the source yourself. Pass `checks` to run only those names;
    unknown names are an error. Findings are capped at 200 (errors first); `truncated` counts the rest."""
    async with sessions() as session:
        return await manuscript_agent_checks.check_manuscript(session, manuscript_id, checks)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def check_dois(manuscript_id: uuid.UUID) -> doi_service.DoiCheckResult:
    """Use to check each DOI in the manuscript's .bib files against Crossref, the same check as the app's Check DOIs
    online. Only the DOIs are sent: no email and nothing else. It does nothing when Crossref is turned off in Settings
    (error crossref_disabled). Returns the findings (a DOI Crossref does not know is an error, a failed lookup a
    warning), with `checked` and `not_checked` counts; DOIs past the cap or the time limit are not checked."""
    async with sessions() as session:
        return await doi_service.run_doi_check(session, manuscript_id)


@mcp.tool()
@recoverable
async def start_draft_review(
    manuscript_id: uuid.UUID,
    mode: Literal["light", "full"] = "light",
    confirm_remote: bool = False,
    confirm_full: bool = False,
) -> manuscript_draft_review.DraftReviewOut:
    """Use to start PaperLab's tough whole-draft review: three reviewers (ideas and definitions, evidence and
    experiments, practical use) read the saved main .tex and the files it inputs, and a skeptic tries to refute each
    issue. It runs in the background on the owner's model; poll get_draft_review. mode "light" (default) is 3
    reviewers and 1 skeptic per issue, one round, at most 11 model calls. mode "full" is 3 skeptics per issue and up
    to 2 rounds, about 42 and at most 54 calls: it answers full_needs_confirm with the estimate until the owner agreed
    and you pass confirm_full=true. A draft over 40,000 characters (up to 160,000) is read in parts split at its
    sections, 3 reviewer calls per part, light mode only: full answers full_one_part. It never edits the draft and
    never writes wording: every issue has a severity, the
    section, a summary, an exact quote of the draft with its file and line, and a close criterion (what an edit must
    satisfy). Fix the draft yourself. A remote model needs confirm_remote=true after the owner agreed. It answers
    review_running while one is live, and paper_too_short or paper_too_long when the draft cannot be reviewed."""
    async with sessions() as session:
        started = await manuscript_draft_review.start(
            session, manuscript_id, mode=mode, confirm_remote=confirm_remote, confirm_full=confirm_full
        )
        return manuscript_draft_review.DraftReviewOut(**started)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_draft_review(manuscript_id: uuid.UUID) -> manuscript_draft_review.DraftReviewState:
    """Use to read the latest tough draft review of a manuscript: status (queued, running, done, failed, interrupted),
    progress (stage, calls_done of calls_max), and when done the issues, blocker first, then major, minor, nit.
    `refuted` lists issues the skeptic dropped; `counts` says how many model issues were discarded for no exact quote
    or no close criterion. review is null before the first start."""
    async with sessions() as session:
        return manuscript_draft_review.DraftReviewState(**await manuscript_draft_review.state(session, manuscript_id))


@mcp.tool()
@recoverable
async def cancel_draft_review(manuscript_id: uuid.UUID, review_id: uuid.UUID) -> manuscript_draft_review.DraftReviewOut:
    """Use to stop a running tough draft review (review_id from start_draft_review). A queued or running review stops
    and reads as failed with reason cancelled; a finished review is returned unchanged."""
    async with sessions() as session:
        return manuscript_draft_review.DraftReviewOut(
            **await manuscript_draft_review.cancel(session, manuscript_id, review_id)
        )


@mcp.tool()
@recoverable
async def start_manuscript_review(
    manuscript_id: uuid.UUID, include_uncited: bool = True, confirm_large: bool = False, allow_remote: bool = False
) -> manuscript_agent_review.ReviewStarted:
    """Use to check every cited sentence of every .tex file of a manuscript against the papers it cites, in one run
    (the studio's "Review all files"). It returns at once; poll get_manuscript_review. Runs of more than 30 checks
    do not start until you pass confirm_large=true: the first call then returns started=false, needs_confirm=true
    and the pair count, so tell the owner the count (a local model can take hours) and call again only if they agree.
    Every answer names the default model it runs on (model, model_is_local, model_host), so ask about size and a
    remote model in one question.
    include_uncited also asks the model which uncited sentences are claims. A remote default model is refused
    unless the owner agreed and you pass allow_remote=true. The reviewer only judges; it never proposes wording."""
    async with sessions() as session:
        return await manuscript_agent_review.start_review(
            session, manuscript_id, include_uncited, confirm_large, allow_remote
        )


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_manuscript_review(manuscript_id: uuid.UUID) -> manuscript_agent_review.ReviewView:
    """Use to read the manuscript's latest citation review: run (status, done of total), counts by outcome
    (supported, partially_supported, not_supported = contradicted, not_addressed = not found in the paper,
    cannot_verify, claim = uncited claim, unfinished) and items with file, sentence, cite key, paper, verdict, reason
    and the paper's quote with its page. Problems come first; items are capped at 200 and `truncated` counts the rest.
    Verdicts are AI judgements: tell the owner they need checking against the quotes. It can be read while a run is
    going. No run yet gives run=null."""
    async with sessions() as session:
        return await manuscript_agent_review.get_review(session, manuscript_id)


@mcp.tool()
@recoverable
async def cancel_manuscript_review_all(
    manuscript_id: uuid.UUID, run_id: uuid.UUID
) -> manuscript_agent_review.ReviewRunOut:
    """Use to stop a running citation review (run_id from start_manuscript_review). The run stops after the check it
    is on; unchecked rows are marked cancelled. A finished run is left as it is."""
    async with sessions() as session:
        return await manuscript_agent_review.cancel_review(session, manuscript_id, run_id)


class GuidelineOption(TypedDict):
    id: str
    label: str
    applies_to: str


class ChecklistReply(TypedDict):
    guideline: str | None
    items: list[reporting_guidelines.ItemView]
    done: int
    total: int
    available: list[GuidelineOption]


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_manuscript_checklist(manuscript_id: uuid.UUID) -> ChecklistReply:
    """Use to read a manuscript's reporting-guideline checklist (PRISMA 2020, STROBE, CONSORT, ML / engineering):
    the chosen guideline, every item with its section, text and ticked state, and the count. Also lists the available
    guidelines. Items are suggestions for the author; an incomplete list never blocks compile or export."""
    async with sessions() as session:
        m = await manuscripts.get(session, manuscript_id)
        return {
            **reporting_guidelines.view(m.checklist).model_dump(),
            "available": [
                {"id": g.id, "label": g.label, "applies_to": g.applies_to}
                for g in reporting_guidelines.all_guidelines()
            ],
        }


@mcp.tool()
@recoverable
async def set_manuscript_checklist(
    manuscript_id: uuid.UUID,
    guideline: str | None = None,
    tick: list[str] | None = None,
    untick: list[str] | None = None,
) -> reporting_guidelines.ChecklistView:
    """Use to choose a guideline (leave it out to keep the current one; this tool cannot clear it) and tick or untick
    items. Tick only what the author confirmed is covered, never to make a count look good, and never write wording
    for the author. Choosing a guideline ticks nothing. It does not touch the text or the final steps. Unknown ids are
    an error listing the valid ones."""
    async with sessions() as session:
        m = await manuscripts.get(session, manuscript_id)
        new = reporting_guidelines.apply(m.checklist, guideline, tick or [], untick or [])  # read-modify-write
        m = await manuscripts.update(session, manuscript_id, checklist=new)
        await session.commit()  # manuscripts.update does not commit; the agent modules commit themselves
        return reporting_guidelines.view(m.checklist)


@mcp.tool()
@recoverable
async def compile_manuscript(manuscript_id: uuid.UUID) -> manuscript_agent_compile.CompileRequested:
    """Use to compile a manuscript to PDF. It returns at once (state queued, or again if one is already running);
    poll get_compile_result until finished."""
    async with sessions() as session:
        return await manuscript_agent_compile.compile_manuscript(session, manuscript_id)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def get_compile_result(
    manuscript_id: uuid.UUID, include_log: bool = False
) -> manuscript_agent_compile.CompileView:
    """Use to read a manuscript's latest compile: status (never, running, ok, failed), finished, errors with file and
    line, and the PDF's page count. Poll after compile_manuscript until finished; include_log adds the log's tail.
    undefined_citations and undefined_references list the keys and labels nothing defines. A failed compile always has
    an entry in errors: kind `engine` is the PDF engine's own message."""
    async with sessions() as session:
        return await manuscript_agent_compile.get_compile_result(session, manuscript_id, include_log)


@mcp.tool(annotations=READ_ONLY)
@recoverable
async def read_manuscript_pdf_text(
    manuscript_id: uuid.UUID, first_page: int = 1, last_page: int | None = None
) -> manuscript_agent_compile.PdfText:
    """Use to read the text of a manuscript's compiled PDF page by page, to check how it came out; long ranges are
    cut (next_page says where to continue). from_latest_compile=false means the PDF is older than the last compile."""
    async with sessions() as session:
        return await manuscript_agent_compile.read_pdf_text(session, manuscript_id, first_page, last_page)
