"""set_paper_doi: a session attaches a DOI to a paper ingest left without one, and the paper is re-enriched from it."""

import base64
import uuid

import pytest
from mcp_fixtures import *  # noqa: F403
from mcp_fixtures import call, result

from app.core.papers import papers
from app.core.workspaces import workspaces
from app.models import PaperStatus

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]
RUN = uuid.uuid4().hex[:8]
PDF = base64.b64encode(b"%PDF-1.7\n%a paper without a DOI\n").decode()


async def uploaded(session, label: str) -> str:
    ws = f"Set DOI {label} {RUN}"
    await workspaces.create(session, ws)
    return result(await call("upload_paper", workspace=ws, filename=f"{label}.pdf", pdf_base64=PDF))["paper_id"]


async def test_set_paper_doi_locks_the_doi_and_queues_a_reingest(session, jobs, pdf_dir):
    paper_id = await uploaded(session, "ok")
    await papers.set_status(session, uuid.UUID(paper_id), PaperStatus.READY)
    jobs.jobs.clear()
    doi = f"10.9999/set-doi-{RUN}"

    out = result(await call("set_paper_doi", paper_id=paper_id, doi=f"https://doi.org/{doi.upper()}"))

    assert out["id"] == paper_id and out["doi"] == doi and out["status"] == "uploaded"
    paper = await papers.get_paper(session, uuid.UUID(paper_id))
    await session.refresh(paper)
    assert "doi" in paper.manual_fields
    assert jobs.jobs == [("ingest_paper", paper_id)]


async def test_set_paper_doi_refuses_a_non_doi_and_a_doi_another_paper_holds(session, jobs, pdf_dir):
    first, second = await uploaded(session, "a"), await uploaded(session, "b")
    doi = f"10.9999/taken-{RUN}"
    result(await call("set_paper_doi", paper_id=first, doi=doi))
    jobs.jobs.clear()

    bad = await call("set_paper_doi", paper_id=second, doi="not a doi")
    taken = await call("set_paper_doi", paper_id=second, doi=doi)

    assert bad.is_error and taken.is_error
    assert taken.structured_content["error"] == "doi_taken"
    assert jobs.jobs == []
