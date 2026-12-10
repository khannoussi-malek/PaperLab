"""How the reader checked the AI on one paper (M87, T11): counted from rows the paper already keeps, never collected."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import uuid

import pytest
from test_sections import paper_with_headings

from app.core.papers import reading_tally
from app.domain.errors import NotFound
from app.models import LLMOutput, Note, PaperLink, PaperMark

pytestmark = pytest.mark.anyio


def output(paper, kind, check_result=None):
    return LLMOutput(
        paper_id=paper.id, kind=kind, content="", model="fake", prompt_version=1, check_result=check_result
    )


def mark(paper, chunk, quote, state, recoloured=False):
    return PaperMark(
        paper_id=paper.id, chunk_id=chunk.id, section_chunk_id=chunk.id, category="claim", quote=quote,
        page=chunk.page, bbox=[[72, 100, 540, 120]], state=state, recoloured=recoloured,
    )  # fmt: skip


def check(*verdicts):
    return {"lines": [{"verdict": v, "text": "t"} for v in verdicts], "dropped": 0}


def draft(offered, dropped):
    return {"lines": [{"text": "t"}] * offered, "dropped": 0, "dropped_lines": list(range(dropped))}


async def test_an_untouched_paper_counts_nothing(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])

    assert await reading_tally.tally(session, paper.id) == reading_tally.ReadingTally(0, 0, 0, 0, 0, 0, 0, 0, 0)


async def test_quiz_questions_and_checks_with_a_miss_or_a_wrong_answer(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    session.add_all(
        [output(paper, "quiz_question") for _ in range(3)]
        + [output(paper, "quiz_check", check("got", "got")), output(paper, "quiz_check", check("got", "missed")),
           output(paper, "quiz_check", check("wrong"))]
    )  # fmt: skip
    await session.flush()

    tally = await reading_tally.tally(session, paper.id)

    assert (tally.questions, tally.checked, tally.checked_with_miss) == (3, 3, 2)


async def test_highlights_count_every_decision_the_reader_made(session):
    paper, [chunk] = await paper_with_headings(session, ["Abstract"])
    session.add_all(
        [mark(paper, chunk, "a", "kept"), mark(paper, chunk, "b", "kept", recoloured=True),
         mark(paper, chunk, "c", "dropped"), mark(paper, chunk, "d", "suggested")]
    )  # fmt: skip
    await session.flush()

    tally = await reading_tally.tally(session, paper.id)

    assert (tally.marks, tally.marks_kept, tally.marks_recoloured, tally.marks_dropped) == (4, 2, 1, 1)


async def test_draft_lines_add_up_across_runs_and_kinds_and_other_outputs_do_not_count(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    session.add_all(
        [output(paper, "nuggets_draft", draft(3, 1)), output(paper, "nuggets_draft", draft(2, 0)),
         output(paper, "links_draft", draft(2, 2)), output(paper, "open_problems_draft", draft(1, 0)),
         output(paper, "five_cs_draft", {"lines": [{"text": "t"}] * 5}), output(paper, "answer")]
    )  # fmt: skip
    await session.flush()

    tally = await reading_tally.tally(session, paper.id)

    assert (tally.lines_offered, tally.lines_dropped) == (8, 3)


async def test_another_papers_rows_do_not_count(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    other, [chunk] = await paper_with_headings(session, ["Abstract"])
    session.add_all([output(other, "quiz_question"), mark(other, chunk, "a", "kept")])
    await session.flush()

    assert await reading_tally.tally(session, paper.id) == reading_tally.ReadingTally(0, 0, 0, 0, 0, 0, 0, 0, 0)


async def test_an_unknown_paper_is_not_found(session):
    with pytest.raises(NotFound):
        await reading_tally.tally(session, uuid.uuid4())


async def test_the_api_answers_the_tally_and_404s_an_unknown_paper(client, session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    session.add(output(paper, "quiz_question"))
    await session.commit()

    body = (await client.get(f"/api/papers/{paper.id}/reading-tally")).json()

    assert body == {
        "questions": 1, "checked": 0, "checked_with_miss": 0, "marks": 0, "marks_kept": 0, "marks_recoloured": 0,
        "marks_dropped": 0, "lines_offered": 0, "lines_dropped": 0,
    }  # fmt: skip
    assert (await client.get(f"/api/papers/{uuid.uuid4()}/reading-tally")).status_code == 404


async def test_a_mark_recoloured_then_dropped_counts_as_dropped_only(session):
    paper, [chunk] = await paper_with_headings(session, ["Abstract"])
    session.add_all(
        [mark(paper, chunk, "a", "dropped", recoloured=True), mark(paper, chunk, "b", "kept", recoloured=True)]
    )
    await session.flush()

    tally = await reading_tally.tally(session, paper.id)

    assert (tally.marks_kept, tally.marks_recoloured, tally.marks_dropped) == (1, 1, 1)


async def test_a_dropped_line_kept_later_from_a_stale_tab_is_not_dropped(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    nuggets = output(paper, "nuggets_draft", draft(3, 2))
    session.add(nuggets)
    await session.flush()
    session.add(
        Note(body="kept anyway", provenance="llm", source_id=nuggets.id, source_block=0)
    )  # dropped line 0, then kept
    await session.flush()

    tally = await reading_tally.tally(session, paper.id)

    assert (tally.lines_offered, tally.lines_dropped) == (3, 1)  # nugget line 1


async def test_deleting_a_quiz_note_leaves_its_question_counted(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    question = output(paper, "quiz_question")
    session.add(question)
    await session.flush()
    note = Note(body="Q and A", provenance="llm", source_id=question.id)
    session.add(note)
    await session.flush()
    await session.delete(note)
    await session.flush()

    assert (await reading_tally.tally(session, paper.id)).questions == 1


async def test_a_check_that_kept_no_line_showed_nothing_and_does_not_count(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    session.add_all([output(paper, "quiz_check", check()), output(paper, "quiz_check", check("got"))])
    await session.flush()

    assert (await reading_tally.tally(session, paper.id)).checked == 1


async def test_a_dropped_link_line_kept_later_counts_as_dropped_again_once_its_link_is_untyped(session):
    paper, _ = await paper_with_headings(session, ["Abstract"])
    other, _ = await paper_with_headings(session, ["Abstract"])
    links = output(paper, "links_draft", draft(2, 2))
    session.add(links)
    await session.flush()
    typed = PaperLink(from_paper=paper.id, to_paper=other.id, label="extends", kind="extends", source_id=links.id)
    session.add(typed)
    await session.flush()
    links.check_result = {**links.check_result, "kept": {"0": str(typed.id), "1": str(uuid.uuid4())}}  # 1: link gone
    await session.flush()

    assert (await reading_tally.tally(session, paper.id)).lines_dropped == 1  # line 1, as the draft shows it

    typed.kind = None  # made untyped again: the draft offers line 0 as dropped again
    await session.flush()

    assert (await reading_tally.tally(session, paper.id)).lines_dropped == 2
