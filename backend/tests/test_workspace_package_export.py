"""M35a Task 1: a workspace exports as one .paperlab file (Review Focus 4: no secret, server path or database id)."""

import io
import json
import uuid
import zipfile
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.config import settings
from app.core.chat import chat, chat_answers
from app.core.citations import citations_bundle_read
from app.core.notes import notes
from app.core.notes.notes import Anchor
from app.core.papers import papers
from app.core.search import prisma_export
from app.core.search.hit_links import record_links
from app.core.workspaces import tags, workspace_package, workspaces
from app.domain.chunking import ChunkDraft
from app.domain.errors import Conflict, NotFound
from app.models import Chunk, LLMConnection, LLMOutput, Note, PaperSources, Workspace, note_papers
from app.models.provenance import WorkspaceBranchState
from app.models.references import ExternalRef
from app.models.workspace_search import (
    SearchRunEligibility,
    WorkspaceSearchCursor,
    WorkspaceSearchHit,
    WorkspaceSearchRun,
)
from tests.screening_pool import make_pool

pytestmark = pytest.mark.anyio

PDF = b"%PDF-1.7 package export test"
SECRET_KEY = "sk-SECRET-KEY-m35"
SECRET_HOST = "http://secret-host.example:9999"
SECRET_EMAIL = "owner-secret@example.org"


async def _export(session, workspace_id, *, pdfs: bool, **kwargs) -> zipfile.ZipFile:
    file = await workspace_package.export_package(session, workspace_id, pdfs=pdfs, **kwargs)
    return zipfile.ZipFile(io.BytesIO(file.read()))


def _json(zf: zipfile.ZipFile, name: str):
    return json.loads(zf.read(name))


async def _seeded(session, pdf_dir):
    """A workspace with a PDF paper, a details-only paper, a note with a highlight, an AI note and a tag."""
    ws = await workspaces.create(session, "Sleep review", description="Night-time studies")
    model = await session.get(Workspace, ws.id)
    model.research_question = "Does sleep help?"
    model.inclusion_criteria = "RCTs"
    model.exclusion_criteria = "Animal studies"
    alpha = await papers.create_paper(
        session,
        "alpha.pdf",
        PDF,
        pdf_dir,
        prefill={"title": "Alpha study", "doi": "10.1/alpha", "pmid": "111", "authors": ["Jane Smith"], "year": 2020},
    )
    beta = await papers.create_metadata_paper(
        session, {"title": "Beta study", "doi": "10.1/beta", "authors": ["Hans Muller"], "year": 2021}, "crossref"
    )
    for paper in (alpha, beta):
        await workspaces.add_paper(session, ws.id, paper.id)
    human = await notes.create_human_note(
        session, "Key finding", Anchor(alpha.id, 1, [(10.0, 20.0, 100.0, 40.0)], "the quoted line"), color="#ff0000"
    )
    ai = Note(body="An AI summary", provenance="llm_edited", kind="summary")
    session.add(ai)
    await session.flush()
    await notes._link(session, ai.id, [alpha.id])
    await session.commit()
    await tags.tag_papers(session, ws.id, "Core", paper_ids=[alpha.id])
    return ws, alpha, beta, human, ai


ANSWER = "Sleep helps [C2], and [C1] agrees."
ALPHA_TEXT, BETA_TEXT = "Alpha says yes.", "Beta says so too."


def _draft(text: str, page: int) -> ChunkDraft:
    return ChunkDraft(ordinal=0, page=page, bbox=[[72.0, 100.0, 300.0, 120.0]], section_title=None, text=text)


async def cited_answer(session, ws, alpha, beta) -> uuid.UUID:
    """A workspace chat answer citing a passage of each seeded paper (C1 on alpha p.1, C2 on beta p.2), saved as chat
    saves it, with a skill and a model."""
    await papers.replace_chunks(session, alpha.id, [_draft(ALPHA_TEXT, 1)])
    await papers.replace_chunks(session, beta.id, [_draft(BETA_TEXT, 2)])
    sources = await chat.chunk_sources(session, Chunk.paper_id == alpha.id)
    sources += await chat.chunk_sources(session, Chunk.paper_id == beta.id)
    prepared = chat.Prepared(
        sources=sources, system="", prompt="", whole_paper=False, skill_label="Plain English", skill_version=2
    )
    return await chat_answers.save_answer(
        session,
        chat.Scope(workspace_id=ws.id),
        "Does sleep help?",
        prepared,
        chat_answers.Reply(ANSWER, "qwen3:8b", "Ollama"),
    )


async def test_a_workspace_answer_exports_with_its_snapshot_under_package_keys(session, pdf_dir):
    ws, alpha, beta, *_ = await _seeded(session, pdf_dir)
    output_id = await cited_answer(session, ws, alpha, beta)
    zf = await _export(session, ws.id, pdfs=False)
    keys = {row["title"]: row["key"] for row in _json(zf, "papers.json")["papers"]}
    [answer] = _json(zf, "answers.json")["answers"]
    saved = await session.get(LLMOutput, output_id)
    assert (answer["question"], answer["content"], answer["model"], answer["connection_name"]) == (
        "Does sleep help?", ANSWER, "qwen3:8b", "Ollama",
    )  # fmt: skip
    assert (answer["skill_label"], answer["skill_version"], answer["prompt_version"]) == (
        "Plain English", 2, chat.CHAT_PROMPT_VERSION,
    )  # fmt: skip
    assert (answer["whole_paper"], answer["notes_used"], answer["notes_total"]) == (False, None, None)
    assert answer["created_at"] == saved.created_at.isoformat()
    assert (answer["slots"], answer["cited"]) == (2, ["C2", "C1"])  # in the order the answer cites them
    passage = {"section": None, "from_abstract": False}
    assert answer["snapshot"] == [
        {"label": "C1", "paper": keys["Alpha study"], "page": 1, "text": ALPHA_TEXT} | passage,
        {"label": "C2", "paper": keys["Beta study"], "page": 2, "text": BETA_TEXT} | passage,
    ]
    assert str(alpha.id).encode() not in zf.read("answers.json")  # the paper's own id stays in the library
    counts = _json(zf, "manifest.json")["counts"]
    assert (counts["answers"], counts["answers_skipped"]) == (1, 0)


async def test_an_answer_saved_before_m33_or_a_paper_answer_is_left_out_and_the_first_is_counted(session, pdf_dir):
    ws, alpha, beta, *_ = await _seeded(session, pdf_dir)
    session.add(
        LLMOutput(workspace_id=ws.id, kind="chat", question="old", content="old [C1]", model="m", prompt_version=1)
    )
    mine = {"kind": "chat", "question": "mine", "content": "mine", "model": "m", "prompt_version": 1}
    session.add(LLMOutput(paper_id=alpha.id, source_snapshot=[], **mine))
    await session.commit()
    zf = await _export(session, ws.id, pdfs=False)
    assert _json(zf, "answers.json") == {"answers": []}
    assert _json(zf, "manifest.json")["counts"] == {
        "papers": 2,
        "notes": 2,
        "pdfs": 0,
        "answers": 0,
        "answers_skipped": 1,
    }


async def test_answers_false_leaves_answers_json_out(session, pdf_dir):
    ws, alpha, beta, *_ = await _seeded(session, pdf_dir)
    await cited_answer(session, ws, alpha, beta)
    zf = await _export(session, ws.id, pdfs=False, answers=False)
    assert "answers.json" not in zf.namelist()
    assert _json(zf, "manifest.json")["counts"]["answers"] == 0


async def test_the_download_route_takes_the_answers_choice(client, session, pdf_dir):
    ws, alpha, beta, *_ = await _seeded(session, pdf_dir)
    await cited_answer(session, ws, alpha, beta)
    with_answers = await client.get(f"/api/workspaces/{ws.id}/package", params={"answers": "true"})
    without = await client.get(f"/api/workspaces/{ws.id}/package", params={"answers": "false"})
    assert "answers.json" in zipfile.ZipFile(io.BytesIO(with_answers.content)).namelist()
    assert "answers.json" not in zipfile.ZipFile(io.BytesIO(without.content)).namelist()
    assert (await client.get(f"/api/workspaces/{ws.id}/package/check", params={"answers": "false"})).status_code == 204


async def test_manifest_names_the_format_and_the_workspace(session, pdf_dir):
    ws, *_ = await _seeded(session, pdf_dir)
    zf = await _export(session, ws.id, pdfs=False)
    manifest = _json(zf, "manifest.json")
    assert manifest["format"] == "paperlab-workspace" and manifest["format_version"] == 1
    assert isinstance(manifest["paperlab_version"], str) and manifest["created_at"]
    assert manifest["workspace"] == {
        "name": "Sleep review",
        "description": "Night-time studies",
        "research_question": "Does sleep help?",
        "inclusion_criteria": "RCTs",
        "exclusion_criteria": "Animal studies",
    }
    assert manifest["counts"] == {"papers": 2, "notes": 2, "pdfs": 0, "answers": 0, "answers_skipped": 0}


async def test_papers_are_keyed_and_carry_their_details(session, pdf_dir):
    ws, alpha, beta, *_ = await _seeded(session, pdf_dir)
    zf = await _export(session, ws.id, pdfs=False)
    rows = {row["title"]: row for row in _json(zf, "papers.json")["papers"]}
    assert sorted(row["key"] for row in rows.values()) == ["p1", "p2"]
    assert rows["Alpha study"]["doi"] == "10.1/alpha" and rows["Alpha study"]["pmid"] == "111"
    assert rows["Alpha study"]["authors"] == ["Jane Smith"] and rows["Alpha study"]["year"] == 2020
    assert rows["Alpha study"]["has_pdf"] is True and "pdf" not in rows["Alpha study"]
    assert rows["Beta study"]["has_pdf"] is False
    assert all("file_path" not in row and "id" not in row for row in rows.values())


async def test_notes_keep_provenance_colour_kind_and_highlights(session, pdf_dir):
    ws, alpha, *_ = await _seeded(session, pdf_dir)
    zf = await _export(session, ws.id, pdfs=False)
    papers_json = {row["title"]: row["key"] for row in _json(zf, "papers.json")["papers"]}
    by_body = {row["body"]: row for row in _json(zf, "notes.json")["notes"]}
    human = by_body["Key finding"]
    assert (human["provenance"], human["color"], human["kind"]) == ("human", "#ff0000", None)
    assert human["papers"] == [papers_json["Alpha study"]]
    assert human["highlights"] == [
        {
            "paper": papers_json["Alpha study"],
            "page": 1,
            "rects": [[10.0, 20.0, 100.0, 40.0]],
            "quoted_text": "the quoted line",
        }
    ]
    assert by_body["An AI summary"]["provenance"] == "llm_edited"
    assert by_body["An AI summary"]["kind"] == "summary"
    assert all(note["created_at"] and note["updated_at"] for note in by_body.values())


async def test_tags_land_on_the_right_papers(session, pdf_dir):
    ws, *_ = await _seeded(session, pdf_dir)
    zf = await _export(session, ws.id, pdfs=False)
    papers_json = {row["title"]: row["key"] for row in _json(zf, "papers.json")["papers"]}
    assert _json(zf, "tags.json")["tags"] == [{"name": "Core", "papers": [papers_json["Alpha study"]]}]


async def test_screening_and_prisma_match_prisma_export(session):
    ws, hits = await make_pool(session, [("first abstract", "relevant"), ("second abstract", "not_relevant")])
    hits[0].suggestion, hits[0].suggestion_model, hits[0].suggestion_reason = (
        "exclude",
        "Ollama · qwen3:8b",
        "wrong_topic",
    )
    await session.flush()
    expected = await prisma_export.prisma_export(session, ws.id, None)
    zf = await _export(session, ws.id, pdfs=False)
    prisma = _json(zf, "prisma.json")
    assert (prisma["identified"], prisma["stage1_screened"], prisma["stage1_excluded"]) == (
        expected.identified,
        expected.stage1_screened,
        expected.stage1_excluded,
    )
    assert prisma["sought"] == expected.sought and prisma["included"] == expected.included
    assert [run["key"] for run in prisma["runs"]] == ["r1"] and "id" not in prisma["runs"][0]
    screening = _json(zf, "screening.json")
    assert screening["runs"][0]["query"] == "q" and screening["runs"][0]["key"] == "r1"
    assert len(screening["hits"]) == 2
    suggested = next(h for h in screening["hits"] if h["ai_suggestion"])
    assert suggested["ai_suggestion"]["ai"] is True and suggested["ai_suggestion"]["model"] == "Ollama · qwen3:8b"
    assert suggested["stage1"]["status"] == "relevant" and suggested["run"] == "r1"


async def test_stage2_verdicts_are_listed_per_hit(session):
    ws, hits = await make_pool(session, [("only abstract", "relevant")])
    paper = await papers.create_metadata_paper(session, {"title": "Gamma", "doi": "10.1/gamma"}, "crossref")
    await workspaces.add_paper(session, ws.id, paper.id)
    hits[0].paper_id = paper.id
    session.add(SearchRunEligibility(paper_id=paper.id, search_run_id=hits[0].run_id, stage2_status="include"))
    await session.flush()
    zf = await _export(session, ws.id, pdfs=False)
    [hit] = _json(zf, "screening.json")["hits"]
    assert hit["stage2"] == {"status": "include", "exclude_reason": None} and hit["paper"] == "p1"


async def test_pdfs_only_when_asked(session, pdf_dir):
    ws, *_ = await _seeded(session, pdf_dir)
    without = await _export(session, ws.id, pdfs=False)
    assert not [name for name in without.namelist() if name.startswith("pdfs/")]
    with_pdfs = await _export(session, ws.id, pdfs=True)
    rows = {row["title"]: row for row in _json(with_pdfs, "papers.json")["papers"]}
    member = rows["Alpha study"]["pdf"]
    assert member == f"pdfs/{rows['Alpha study']['key']}.pdf" and with_pdfs.read(member) == PDF
    assert "pdf" not in rows["Beta study"]
    assert [n for n in with_pdfs.namelist() if n.startswith("pdfs/")] == [member]
    assert _json(with_pdfs, "manifest.json")["counts"]["pdfs"] == 1


async def test_no_secret_server_path_or_database_id_in_the_zip(session, pdf_dir):  # Review Focus 4
    ws, alpha, beta, human, ai = await _seeded(session, pdf_dir)
    session.add(LLMConnection(kind="anthropic", label="m35 secret", base_url=SECRET_HOST, api_key=SECRET_KEY))
    sources = await session.get(PaperSources, True)
    if sources is None:
        sources = PaperSources(id=True)
        session.add(sources)
    sources.openalex_api_key, sources.contact_email = SECRET_KEY, SECRET_EMAIL
    await session.flush()
    ids = [str(x) for x in (ws.id, alpha.id, beta.id, human.id, ai.id)]
    zf = await _export(session, ws.id, pdfs=True)
    forbidden = [SECRET_KEY, SECRET_HOST, SECRET_EMAIL, str(settings.pdf_dir), "/data/", *ids]
    for name in zf.namelist():
        data = zf.read(name)
        for needle in forbidden:
            assert needle.encode() not in data, f"{needle!r} leaked into {name}"


async def test_the_download_route_serves_the_package(client, session, pdf_dir):
    ws, *_ = await _seeded(session, pdf_dir)
    response = await client.get(f"/api/workspaces/{ws.id}/package", params={"pdfs": "true"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    assert response.headers["content-disposition"] == 'attachment; filename="sleep-review.paperlab"'
    zf = zipfile.ZipFile(io.BytesIO(response.content))
    assert "manifest.json" in zf.namelist() and any(n.startswith("pdfs/") for n in zf.namelist())


async def test_an_unknown_workspace_is_not_found(session):
    with pytest.raises(NotFound):
        await workspace_package.export_package(session, uuid.uuid4(), pdfs=False)


async def test_a_paper_link_outside_the_workspace_is_not_exported(session, pdf_dir):
    ws, alpha, beta, human, _ = await _seeded(session, pdf_dir)
    outside = await papers.create_metadata_paper(session, {"title": "Outside paper", "doi": "10.1/out"}, "crossref")
    await notes._link(session, human.id, [outside.id])
    await session.commit()
    zf = await _export(session, ws.id, pdfs=False)
    assert "Outside paper" not in zf.read("papers.json").decode()
    assert "10.1/out" not in zf.read("notes.json").decode()
    linked = await session.scalars(select(note_papers.c.paper_id).where(note_papers.c.note_id == human.id))
    assert outside.id in set(linked)


async def test_pdfs_over_the_import_cap_are_refused_at_export(session, pdf_dir, monkeypatch):  # M35 review M3
    ws, *_ = await _seeded(session, pdf_dir)
    monkeypatch.setattr(citations_bundle_read, "MAX_ZIP_BYTES", 100)
    with pytest.raises(Conflict, match="package_too_large_with_pdfs"):
        await workspace_package.export_package(session, ws.id, pdfs=True)
    with pytest.raises(Conflict, match="package_too_large_with_pdfs"):
        await workspace_package.check_export(session, ws.id, pdfs=True)
    with pytest.raises(Conflict, match="^package_too_large$"):  # without PDFs it's the same cap, worded without them
        await workspace_package.check_export(session, ws.id, pdfs=False)
    monkeypatch.setattr(citations_bundle_read, "MAX_ZIP_BYTES", 200 * 1024 * 1024)
    await workspace_package.check_export(session, ws.id, pdfs=True)


async def test_the_api_refuses_an_oversize_package_before_it_is_downloaded(client, session, pdf_dir, monkeypatch):
    ws, *_ = await _seeded(session, pdf_dir)
    monkeypatch.setattr(citations_bundle_read, "MAX_ZIP_BYTES", 100)
    refused = await client.get(f"/api/workspaces/{ws.id}/package/check", params={"pdfs": "true"})
    assert refused.status_code == 409 and refused.json()["detail"] == "package_too_large_with_pdfs"
    monkeypatch.setattr(citations_bundle_read, "MAX_ZIP_BYTES", 200 * 1024 * 1024)
    fine = await client.get(f"/api/workspaces/{ws.id}/package/check", params={"pdfs": "true"})
    assert fine.status_code == 204


# ---- M35c Task 1: screening v2 ----

BASE = datetime(2026, 11, 1, tzinfo=timezone.utc)
SECRET_CURSOR = "cursor-secret-m35c"


async def screened(session, pdf_dir):
    """A workspace with live screening: a database run (two sources, a cursor and a warning carrying secrets), a
    snowball run from alpha, four hits with decisions and suggestions, eligibility, two links and two branch states.
    Alpha (a member) has a PDF; gamma is outside the workspace."""
    ws, alpha, beta, _, _ = await _seeded(session, pdf_dir)
    gamma = await papers.create_metadata_paper(
        session, {"title": "Gamma study", "doi": "10.1/gamma", "authors": ["Ana Lopez"], "year": 2019}, "crossref"
    )
    model = await session.get(Workspace, ws.id)
    model.screening_ranked_used, model.screening_criteria = True, "RCTs of sleep"
    run1 = WorkspaceSearchRun(
        workspace_id=ws.id,
        query_text="sleep trial",
        query_overrides_json={"crossref": "sleep RCT"},
        filters_json={},
        sources_json=["openalex", "crossref"],
        status="exhausted",
        started_at=BASE,
        stats_json={
            "per_source_raw_count": {"openalex": 3, "crossref": 2},
            "per_source_new_hits": {"openalex": 3},
            "warnings": [{"source": "openalex", "message": f"slow, api_key={SECRET_KEY}"}],
        },
    )
    run2 = WorkspaceSearchRun(
        workspace_id=ws.id,
        query_text='Snowball from "Alpha study"',
        query_overrides_json={},
        filters_json={},
        sources_json=["semantic_scholar"],
        status="exhausted",
        started_at=BASE + timedelta(hours=1),
        stats_json={},
    )
    session.add_all([run1, run2])
    await session.flush()
    session.add_all(
        [
            WorkspaceSearchCursor(
                run_id=run1.id, source="openalex", cursor_json={"value": 2, "api_key": SECRET_CURSOR}, exhausted=True
            ),
            WorkspaceSearchCursor(
                run_id=run1.id,
                source="crossref",
                cursor_json={"errors": 1},
                exhausted=False,
                last_error=f"timed out for mailto={SECRET_EMAIL}",
            ),
            WorkspaceSearchCursor(run_id=run2.id, source="semantic_scholar", cursor_json={"value": 0}, exhausted=True),
        ]
    )

    async def ref(title, doi):
        row = ExternalRef(title=title, doi=doi, authors=["Jane Smith"], year=2020, venue="Sleep J")
        session.add(row)
        await session.flush()
        return row

    alpha_ref = await ref("Alpha study", "10.1/alpha")
    alpha_hit = WorkspaceSearchHit(
        workspace_id=ws.id,
        run_id=run1.id,
        external_ref_id=alpha_ref.id,
        source_method="database_search",
        normalized_title="alpha study",
        first_seen_at=BASE,
        paper_id=alpha.id,
        stage1_status="relevant",
        stage1_decided_at=BASE,
        acquisition_status="imported",
        priority=4,
        topic_fit="same_topic", graph_links=7, graph_rank=350,
        suggestion="include",
        suggestion_reason=None,
        suggestion_note="fits",
        suggestion_model="Ollama · qwen3:8b",
        suggestion_relevance=5,
        suggestion_confidence="high",
        suggestion_quotes=[{"quote": "sleep", "section": "Results"}],
        suggestion_flags=[],
        suggestion_prompt_version=3,
        suggested_at=BASE,
    )
    beta_hit = WorkspaceSearchHit(
        workspace_id=ws.id,
        run_id=run1.id,
        external_ref_id=(await ref("Beta study", "10.1/beta")).id,
        source_method="database_search",
        normalized_title="beta study",
        first_seen_at=BASE + timedelta(seconds=1),
        paper_id=beta.id,
        stage1_status="not_relevant",
        stage1_exclude_reason="wrong_topic",
        stage1_note="off topic",
        stage1_decided_at=BASE,
        suggestion="exclude",
        suggestion_reason="wrong_topic",
        suggestion_flags=["no_abstract"],
    )
    delta_hit = WorkspaceSearchHit(
        workspace_id=ws.id,
        run_id=run1.id,
        external_ref_id=(await ref("Delta study", None)).id,
        source_method="database_search",
        normalized_title="delta study",
        first_seen_at=BASE + timedelta(seconds=2),
        stage1_status="maybe",
        stage1_decided_at=BASE,
    )
    gamma_hit = WorkspaceSearchHit(
        workspace_id=ws.id,
        run_id=run2.id,
        external_ref_id=(await ref("Gamma study", "10.1/gamma")).id,
        source_method="snowball_backward",
        normalized_title="gamma study",
        first_seen_at=BASE + timedelta(hours=1),
        seed_paper_id=alpha.id,
        snowball_round=1,
        paper_id=gamma.id,
        stage1_status="relevant",
        stage1_decided_at=BASE,
    )
    session.add_all([alpha_hit, beta_hit, delta_hit, gamma_hit])
    await session.flush()
    run2.stats_json = {
        "snowball": {
            "seeds": [
                {
                    "id": str(alpha.id),
                    "kind": "paper",
                    "title": "Alpha study",
                    "hit_id": str(alpha_hit.id),
                    "found": {"cites": 1, "cited_by": 0},
                    "new": {"cites": 1, "cited_by": 0},
                    "errors": {},
                    "done": ["cites"],
                    "skipped": None,
                    "error": None,
                }
            ],
            "directions": ["cites"],
        }
    }
    session.add_all(
        [
            SearchRunEligibility(paper_id=alpha.id, search_run_id=run1.id, stage2_status="include", assessed_at=BASE),
            SearchRunEligibility(
                paper_id=gamma.id,
                search_run_id=run2.id,
                stage2_status="exclude",
                stage2_exclude_reason="wrong_study_type",
                assessed_at=BASE,
            ),
        ]
    )
    await record_links(session, run1, [alpha_hit.id, beta_hit.id], "search", None, None)
    await record_links(session, run2, [gamma_hit.id], "cites", alpha_hit.id, None)
    session.add_all(
        [
            WorkspaceBranchState(
                workspace_id=ws.id,
                hit_id=alpha_hit.id,
                state="go_further",
                directions=["cites"],
                reason="core trial",
                set_by="screening",
            ),
            WorkspaceBranchState(workspace_id=ws.id, paper_id=beta.id, state="stopped", set_by="owner"),
        ]
    )
    await session.commit()
    return ws, {
        "alpha": alpha,
        "beta": beta,
        "gamma": gamma,
        "run1": run1,
        "run2": run2,
        "alpha_hit": alpha_hit,
        "beta_hit": beta_hit,
        "delta_hit": delta_hit,
        "gamma_hit": gamma_hit,
    }


async def test_v2_declares_its_version_and_carries_every_hit_field(session, pdf_dir):  # Review Focus 1
    ws, _ = await screened(session, pdf_dir)
    screening = _json(await _export(session, ws.id, pdfs=True), "screening.json")
    assert screening["version"] == 2
    assert screening["workspace"] == {"screening_criteria": "RCTs of sleep", "screening_ranked_used": True}
    assert len(screening["hits"]) == 4
    assert all(h["key"].startswith("h") for h in screening["hits"])
    alpha = next(h for h in screening["hits"] if h["title"] == "Alpha study")
    assert alpha["external_ids"] == {} and alpha["authors"] == ["Jane Smith"] and alpha["year"] == 2020
    assert (alpha["venue"], alpha["abstract"], alpha["source_type"]) == ("Sleep J", None, None)
    assert (alpha["published_doi"], alpha["published_venue"]) == (None, None)
    assert (alpha["snowball_round"], alpha["seed_paper"], alpha["acquisition_status"]) == (None, None, "imported")
    assert (alpha["graph_links"], alpha["graph_rank"]) == (7, 350)
    assert (alpha["priority"], alpha["topic_fit"], alpha["stage1_decided_at"]) == (4, "same_topic", BASE.isoformat())
    assert alpha["first_seen_at"] == BASE.isoformat() and alpha["stage1"]["status"] == "relevant"
    assert alpha["ai_suggestion"] == {
        "ai": True,
        "suggestion": "include",
        "reason": None,
        "note": "fits",
        "model": "Ollama · qwen3:8b",
        "relevance": 5,
        "confidence": "high",
        "quotes": [{"quote": "sleep", "section": "Results"}],
        "flags": [],
        "prompt_version": 3,
        "suggested_at": BASE.isoformat(),
    }
    gamma = next(h for h in screening["hits"] if h["title"] == "Gamma study")
    paper_keys = {
        p["title"]: p["key"] for p in _json(await _export(session, ws.id, pdfs=True), "papers.json")["papers"]
    }
    assert gamma["seed_paper"] == paper_keys["Alpha study"] and gamma["snowball_round"] == 1
    assert gamma["source_method"] == "snowball_backward" and gamma["paper"] == paper_keys["Gamma study"]


async def test_v2_runs_carry_stats_and_paging_state_only(session, pdf_dir):  # Review Focus 1, secrecy
    ws, _ = await screened(session, pdf_dir)
    screening = _json(await _export(session, ws.id, pdfs=True), "screening.json")
    run1 = next(r for r in screening["runs"] if r["query"] == "sleep trial")
    assert run1["query_overrides"] == {"crossref": "sleep RCT"} and run1["stopped_at"] is None
    assert run1["stats"]["per_source_raw_count"] == {"openalex": 3, "crossref": 2}
    assert "api_key=***" in run1["stats"]["warnings"][0]["message"] and SECRET_KEY not in str(run1["stats"])
    cursors = {c["source"]: c for c in run1["cursors"]}
    assert cursors["openalex"] == {"source": "openalex", "exhausted": True, "cursor": {"value": 2}, "last_error": None}
    assert cursors["crossref"]["cursor"] == {"errors": 1} and cursors["crossref"]["exhausted"] is False
    assert cursors["crossref"]["last_error"] == "timed out for mailto=***"
    run2 = next(r for r in screening["runs"] if r["query"].startswith("Snowball"))
    seed = run2["stats"]["snowball"]["seeds"][0]
    paper_keys = {
        p["title"]: p["key"] for p in _json(await _export(session, ws.id, pdfs=True), "papers.json")["papers"]
    }
    hit_keys = {h["title"]: h["key"] for h in screening["hits"]}
    assert "id" not in seed and "hit_id" not in seed
    assert (seed["paper"], seed["hit"]) == (paper_keys["Alpha study"], hit_keys["Alpha study"])


async def test_v2_eligibility_links_and_branches_use_package_keys(session, pdf_dir):
    ws, rows = await screened(session, pdf_dir)
    screening = _json(await _export(session, ws.id, pdfs=True), "screening.json")
    keys = {h["title"]: h["key"] for h in screening["hits"]}
    papers_json = {
        p["title"]: p["key"] for p in _json(await _export(session, ws.id, pdfs=True), "papers.json")["papers"]
    }
    run_keys = {r["query"]: r["key"] for r in screening["runs"]}
    assert {
        "paper": papers_json["Alpha study"],
        "run": run_keys["sleep trial"],
        "stage2_status": "include",
        "exclude_reason": None,
        "assessed_at": BASE.isoformat(),
    } in screening["eligibility"]
    gamma_elig = next(e for e in screening["eligibility"] if e["paper"] == papers_json["Gamma study"])
    assert gamma_elig["stage2_status"] == "exclude" and gamma_elig["exclude_reason"] == "wrong_study_type"
    kinds = sorted(((link["kind"], link["child_hit"], link["parent_hit"]) for link in screening["links"]), key=str)
    assert kinds == sorted(
        [
            ("search", keys["Alpha study"], None),
            ("search", keys["Beta study"], None),
            ("cites", keys["Gamma study"], keys["Alpha study"]),
        ],
        key=str,
    )
    branches = {(b["hit"], b["paper"]): b for b in screening["branches"]}
    assert branches[(keys["Alpha study"], None)] == {
        "hit": keys["Alpha study"],
        "paper": None,
        "state": "go_further",
        "directions": ["cites"],
        "reason": "core trial",
        "set_by": "screening",
    }
    assert branches[(None, papers_json["Beta study"])]["state"] == "stopped"


async def test_v2_marks_papers_outside_the_workspace(session, pdf_dir):
    ws, rows = await screened(session, pdf_dir)
    zf = await _export(session, ws.id, pdfs=True)
    rows_by_title = {p["title"]: p for p in _json(zf, "papers.json")["papers"]}
    assert rows_by_title["Alpha study"]["member"] is True and rows_by_title["Beta study"]["member"] is True
    gamma = rows_by_title["Gamma study"]
    assert gamma["member"] is False and "pdf" not in gamma and gamma["doi"] == "10.1/gamma"
    assert gamma["key"] not in {rows_by_title["Alpha study"]["key"], rows_by_title["Beta study"]["key"]}


async def test_v2_leaks_no_secret_or_database_id(session, pdf_dir):  # Review Focus 4, extended to screening
    ws, rows = await screened(session, pdf_dir)
    ids = [str(v.id) for v in rows.values() if hasattr(v, "id")] + [str(ws.id)]
    zf = await _export(session, ws.id, pdfs=True)
    for name in zf.namelist():
        data = zf.read(name).decode("utf-8", "ignore") if not name.startswith("pdfs/") else ""
        for needle in (SECRET_KEY, SECRET_CURSOR, SECRET_EMAIL, *ids):
            assert needle not in data, f"{needle!r} leaked into {name}"
