"""The open-problems draft (M83 §3): its inputs, the saved draft, keeping a line as a future_work note, and dropping
one."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import pytest
from sqlalchemy import delete, select
from test_five_cs_draft import add_mark, three_kept
from test_nuggets import CLAIM, suggest

from app.core.notes import nuggets, open_problems
from app.core.notes.notes import _link
from app.domain.errors import Conflict, NotFound
from app.models import LLMOutput, Note, NoteKind, Paper, PaperLink, PaperMark, Provenance
from app.providers.llm_fake import FakeLLM

pytestmark = pytest.mark.anyio

ASSUMPTION = "We assume every document fits inside one short reading window."
QUESTION = "does this hold beyond the setting the paper tested?"


async def kept_nugget(session, paper):
    output_id, _ = await suggest(session, paper)
    return await nuggets.keep_nugget(session, paper.id, output_id, 0)


async def add_rebuild_check(session, paper, lines):
    note = Note(body="My rebuild of the paper.", provenance=Provenance.HUMAN, kind=NoteKind.RECONSTRUCTION)
    session.add(note)
    await session.flush()
    await _link(session, note.id, [paper.id])
    session.add(
        LLMOutput(
            paper_id=paper.id, kind="check", question=note.body, content="", source_chunks=[], source_notes=[note.id],
            whole_paper=False, model="fake", prompt_version=3, check_result={"lines": lines, "dropped": 0},
        )
    )  # fmt: skip
    await session.commit()


async def draft(session, paper):
    """Prepares, runs the fake model and saves the draft; returns (output id, the streamed tokens)."""
    prep = await open_problems.prepare_problems(session, paper.id)
    lines = open_problems.ProblemLines(FakeLLM(), prep)
    tokens = [token async for token in lines.stream(prep.prepared.system, prep.prepared.prompt)]
    return await open_problems.save_problems(session, prep, lines, "fake", "Fake"), tokens


async def with_nugget_and_assumption(session):
    paper, chunks, kept = await three_kept(session)
    nugget = await kept_nugget(session, paper)
    assumption = await add_mark(session, paper, chunks[3], ASSUMPTION, category="assumption")
    return paper, nugget, assumption


async def test_prepare_refuses_with_no_kept_nugget_and_no_rebuild_line(session):
    paper, _, _ = await three_kept(session)
    await add_rebuild_check(session, paper, [{"verdict": "supported", "text": "Recall is measured.", "cited": [1]}])
    with pytest.raises(Conflict, match="nothing_to_draft"):
        await open_problems.prepare_problems(session, paper.id)


async def test_prepare_sends_the_rebuild_lines_and_the_contradicting_links(session):
    paper, _, _ = await three_kept(session)
    await add_rebuild_check(session, paper, [
        {"verdict": "supported", "text": "Recall is measured.", "cited": [1]},
        {"verdict": "not_challenged", "text": "recall stays flat on longer texts", "cited": [1]},
        {"verdict": "missing", "text": "No cost figures", "cited": []},
    ])  # fmt: skip
    other = Paper(title="Reader paper", status="ready")
    session.add(other)
    await session.flush()
    session.add(PaperLink(from_paper=other.id, to_paper=paper.id, label="recall on long texts", kind="contradicts"))
    await session.commit()

    prep = await open_problems.prepare_problems(session, paper.id)

    prompt = prep.prepared.prompt
    assert "[R1] Not challenged: recall stays flat on longer texts" in prompt
    assert "[R2] Missing: No cost figures" in prompt and "Recall is measured" not in prompt
    assert '[L1] Contradicts "Reader paper": recall on long texts' in prompt
    assert "[N1]" not in prompt


async def test_a_run_keeps_the_cited_question_and_the_raw_reply_stays_on_the_server(session):
    paper, nugget, assumption = await with_nugget_and_assumption(session)

    output_id, tokens = await draft(session, paper)

    assert tokens == [f"Open problem: {QUESTION} [N1][M1]\n"]
    output = await session.get(LLMOutput, output_id)
    assert "a question with no citation" in output.content and output.check_result["dropped"] == 1
    view = await open_problems.latest_problems(session, paper.id)
    assert [(line.text, line.cites, line.state) for line in view.lines] == [
        (QUESTION, [("N1", CLAIM), ("M1", f'(p.{assumption.page}) "{ASSUMPTION}"')], "offered")
    ]


async def test_keep_saves_a_future_work_note_from_its_nugget_anchored_at_mark_and_nugget(session):
    paper, nugget, assumption = await with_nugget_and_assumption(session)
    output_id, _ = await draft(session, paper)

    view = await open_problems.keep_problem(session, paper.id, output_id, 0)

    note = await session.get(Note, view.id)
    assert (note.kind, note.provenance) == (NoteKind.FUTURE_WORK, Provenance.LLM)
    assert note.body == f"{QUESTION}\nFrom: {CLAIM}"
    assert (note.source_id, note.source_block) == (output_id, 0)
    assert sorted(a.page for a in view.anchors) == sorted([nugget.anchors[0].page, assumption.page])
    again = await open_problems.keep_problem(session, paper.id, output_id, 0)
    assert again.id == view.id
    latest = await open_problems.latest_problems(session, paper.id)
    assert (latest.lines[0].state, latest.lines[0].note_id) == ("kept", view.id)


async def test_keep_after_the_cited_mark_is_gone_keeps_the_anchors_that_remain(session):
    paper, nugget, assumption = await with_nugget_and_assumption(session)
    output_id, _ = await draft(session, paper)
    await session.execute(delete(PaperMark).where(PaperMark.id == assumption.id))
    await session.commit()

    view = await open_problems.keep_problem(session, paper.id, output_id, 0)

    assert [a.page for a in view.anchors] == [nugget.anchors[0].page]


async def test_keep_after_the_cited_nugget_is_gone_keeps_its_from_line_and_the_mark_spot(session):
    paper, nugget, assumption = await with_nugget_and_assumption(session)
    output_id, _ = await draft(session, paper)
    await session.execute(delete(Note).where(Note.id == nugget.id))
    await session.commit()

    view = await open_problems.keep_problem(session, paper.id, output_id, 0)

    assert view.body == f"{QUESTION}\nFrom: {CLAIM}"  # the draft holds the nugget's text
    assert [a.page for a in view.anchors] == [assumption.page]


async def test_a_mark_on_the_nuggets_own_spot_makes_one_anchor(session):
    paper, chunks, kept = await three_kept(session)
    await kept_nugget(session, paper)
    await add_mark(session, paper, chunks[1], ASSUMPTION, category="assumption")  # the Claim mark's chunk and box
    output_id, _ = await draft(session, paper)

    view = await open_problems.keep_problem(session, paper.id, output_id, 0)

    assert [a.page for a in view.anchors] == [kept[0].page]


async def test_prepare_refuses_a_paper_not_ready_and_keep_refuses_another_papers_draft(session):
    paper, _, _ = await with_nugget_and_assumption(session)
    output_id, _ = await draft(session, paper)
    other, _, _ = await three_kept(session)
    with pytest.raises(NotFound, match="draft_not_found"):
        await open_problems.keep_problem(session, other.id, output_id, 0)
    paper.status = "embedding"
    await session.commit()
    with pytest.raises(Conflict, match="paper_not_ready"):
        await open_problems.prepare_problems(session, paper.id)


async def test_drop_hides_a_line_a_later_keep_wins_and_a_kept_line_cannot_be_dropped(session):
    paper, _, _ = await with_nugget_and_assumption(session)
    output_id, _ = await draft(session, paper)
    await open_problems.drop_problem(session, paper.id, output_id, 0)
    assert (await open_problems.latest_problems(session, paper.id)).lines[0].state == "dropped"

    await open_problems.keep_problem(session, paper.id, output_id, 0)
    assert (await open_problems.latest_problems(session, paper.id)).lines[0].state == "kept"
    with pytest.raises(Conflict, match="line_kept"):
        await open_problems.drop_problem(session, paper.id, output_id, 0)
    notes = await session.scalars(select(Note).where(Note.source_id == output_id))
    assert len(notes.all()) == 1
