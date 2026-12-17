"""Checks PaperLab's side of an MCP connection, for the Connect Claude page: starts `python -m mcp_server` the way a
client does, over stdio, and reads the library through it. It can't see a client's own config."""

import logging
import os
import sys
from dataclasses import dataclass
from pathlib import Path

import anyio
from mcp import Client, StdioServerParameters

BACKEND = Path(__file__).resolve().parents[3]
SERVER_MODULE = "mcp_server"  # tests point this at a module that doesn't exist
TOOLS = [
    "accept_suggestions",
    "add_manuscript_figure",
    "add_paper",
    "add_paper_to_workspace",
    "add_papers",
    "cancel_draft_review",
    "cancel_manuscript_review_all",
    "check_dois",
    "check_manuscript",
    "compile_manuscript",
    "continue_search_run",
    "create_manuscript",
    "create_manuscript_blueprint",
    "create_manuscript_file",
    "create_note",
    "create_saved_search",
    "create_workspace",
    "delete_manuscript_file",
    "delete_tag",
    "edit_manuscript_file",
    "enrich_hits",
    "enrich_papers",
    "export_citations",
    "find_through_citations",
    "generate_evidence_card",
    "get_compile_result",
    "get_dataset",
    "get_draft_review",
    "get_evidence_card",
    "get_manuscript_checklist",
    "get_manuscript_review",
    "get_paper",
    "get_prisma",
    "get_screening_criteria",
    "get_screening_suggestions",
    "get_search_run",
    "import_citations",
    "import_hit",
    "list_datasets",
    "list_evidence_cards",
    "list_hits",
    "list_manuscript_files",
    "list_manuscript_templates",
    "list_manuscripts",
    "list_notes",
    "list_papers",
    "list_saved_searches",
    "list_search_runs",
    "list_tags",
    "list_workspaces",
    "novelty_check",
    "paper_references",
    "read_manuscript_file",
    "read_manuscript_pdf_text",
    "read_pages",
    "recheck_free_copies",
    "related_papers",
    "remove_paper_from_workspace",
    "rename_manuscript_file",
    "rename_tag",
    "review_hits",
    "run_prescreen",
    "saved_answers",
    "search_library",
    "set_eligibility",
    "set_manuscript_checklist",
    "set_paper_doi",
    "set_saved_search_enabled",
    "set_screening_criteria",
    "snowball",
    "start_draft_review",
    "start_manuscript_review",
    "start_search_run",
    "stop_prescreen",
    "stop_search_run",
    "tag_papers",
    "untag_papers",
    "upload_paper",
    "verify_claim",
    "verify_claims",
    "write_manuscript_file",
]
# No paper has this id, so get_paper reads the database and answers not_found, without loading the embedding model.
NO_PAPER = "00000000-0000-4000-8000-000000000000"
logger = logging.getLogger(__name__)
COULD_NOT_START = "The MCP server couldn't start. Check the api logs: docker compose logs api."


@dataclass(frozen=True)
class McpCheck:
    ok: bool
    tools: list[str]
    detail: str | None


async def check_server(*, timeout: float = 30) -> McpCheck:
    server = StdioServerParameters(
        command=sys.executable, args=["-m", SERVER_MODULE], env=dict(os.environ), cwd=BACKEND
    )
    tools: list[str] = []
    try:
        with anyio.fail_after(timeout):
            async with Client(server, mode="legacy") as client:
                tools = sorted(tool.name for tool in (await client.list_tools()).tools)
                missing = [name for name in TOOLS if name not in tools]  # extra tools: a newer server, not a fault
                if missing:
                    return McpCheck(
                        ok=False, tools=tools, detail=f"The MCP server is missing tools: {', '.join(missing)}."
                    )
                answer = await client.call_tool("get_paper", {"paper_id": NO_PAPER})
    except TimeoutError:
        return McpCheck(ok=False, tools=tools, detail=f"The MCP server didn't answer within {timeout:g} seconds.")
    except Exception:
        logger.exception("The MCP server check failed")
        return McpCheck(ok=False, tools=tools, detail=COULD_NOT_START)
    if not (answer.is_error and (answer.structured_content or {}).get("error") == "not_found"):
        return McpCheck(ok=False, tools=tools, detail="The MCP server started but couldn't read the library.")
    return McpCheck(ok=True, tools=tools, detail=None)
