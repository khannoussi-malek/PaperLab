"""The pass-1 marks service (M81 §2): the run's sections, what a section saves, placement, the reader's decisions."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import uuid
from pathlib import Path

import pytest
from sqlalchemy import select
from test_briefs_api import HEADINGS
from test_sections import paper_with_headings

from app.core.notes import ai_notes
from app.core.papers import marks
from app.domain.errors import Conflict, InvalidInput, NotFound
from app.models import LLMOutput, PaperMark
from app.providers.llm_fake import fake_tokens

pytestmark = pytest.mark.anyio

METHOD, CONCLUSION = 2, 3
SENTENCE = "The gated memory bank keeps recall stable across long documents for every reader."


def reply(*lines: str) -> str:
    return "\n".join(lines)


async def add_mark(session, paper, chunk, state="suggested", quote="A sentence the reader saw in the paper."):
    mark = PaperMark(
        paper_id=paper.id, chunk_id=chunk.id, section_chunk_id=chunk.id, category="claim", quote=quote,
        page=chunk.page, bbox=[[72, 100, 540, 120]], state=state,
    )  # fmt: skip
    session.add(mark)
    await session.commit()
    return mark


async def test_prepare_run_skips_back_sections(session):
    paper, _ = await paper_with_headings(session, [*HEADINGS, "References"])

    jobs = await marks.prepare_run(session, paper.id)

    assert [job.section.title for job in jobs] == HEADINGS


async def test_prepare_run_refuses_without_pdf(session):
    paper, _ = await paper_with_headings(session, HEADINGS, has_pdf=False)

    with pytest.raises(Conflict, match="^needs_full_text$"):
        await marks.prepare_run(session, paper.id)


async def test_save_section_stores_output_and_marks(session):
    paper, chunks = await paper_with_headings(session, HEADINGS, texts=["Abstract."] * 2 + [SENTENCE, "Other."])
    [job] = [j for j in await marks.prepare_run(session, paper.id) if j.section.title == "2 Method"]
    content = reply(f'Claim: [C1] "{SENTENCE}"', "Junk line")

    result = await marks.save_section(session, paper.id, job, content, "fake", "Fake")

    [saved] = result.marks
    assert (saved.state, saved.category, saved.page) == ("suggested", "claim", chunks[METHOD].page)
    [output] = (await session.scalars(select(LLMOutput).where(LLMOutput.kind == "marks"))).all()
    assert output.check_result == {"kept": 1, "dropped": 1, "cut": False}
    assert output.id == saved.output_id


async def test_pdf_error_falls_back_to_paragraphs(session, monkeypatch):
    paper, chunks = await paper_with_headings(session, HEADINGS, texts=["Abstract."] * 2 + [SENTENCE, "Other."])

    async def a_pdf_file(*_args):
        return Path("paper.pdf")

    def broken_pdf(*_args):
        raise RuntimeError("damaged page")

    monkeypatch.setattr(ai_notes, "get_paper_file", a_pdf_file)
    monkeypatch.setattr(ai_notes, "quote_rects", broken_pdf)
    spot = await ai_notes.place_in_chunk(session, paper.id, chunks[METHOD], SENTENCE)

    assert spot == (chunks[METHOD].page, [[72, 100, 540, 120]])  # the paragraph it sits in


async def test_placement_folds_like_the_quote_rule(session):
    # The chunk breaks "cost-effective" across a line; the quote is typed without the break.
    text = "Results show the cost-\neffective design holds across every paper we read."
    paper, _ = await paper_with_headings(session, ["Abstract", "2 Method"], texts=["Abstract.", text])
    [job] = [j for j in await marks.prepare_run(session, paper.id) if j.section.title == "2 Method"]
    content = 'Claim: [C1] "Results show the cost-effective design holds across every paper we read."'

    result = await marks.save_section(session, paper.id, job, content, "fake", "Fake")

    assert [m.quote for m in result.marks] == [  # the paper's own line break, and the mark still placed
        "Results show the cost- effective design holds across every paper we read."
    ]
    assert result.marks[0].bbox == [[72, 100, 540, 120]]


async def test_unplaceable_mark_dropped_and_counted(session, monkeypatch):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=["Abstract."] * 2 + [SENTENCE, "Other."])
    [job] = [j for j in await marks.prepare_run(session, paper.id) if j.section.title == "2 Method"]

    async def nowhere(*_args):
        return None

    monkeypatch.setattr(marks, "place_in_chunk", nowhere)
    result = await marks.save_section(session, paper.id, job, f'Claim: [C1] "{SENTENCE}"', "fake", "Fake")

    assert (result.marks, result.dropped) == ([], 1)


async def test_repeat_across_sections_dropped(session):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=["Abstract."] * 2 + [SENTENCE, SENTENCE])
    jobs = {j.section.title: j for j in await marks.prepare_run(session, paper.id)}
    line = f'Claim: [C1] "{SENTENCE}"'

    first = await marks.save_section(session, paper.id, jobs["2 Method"], line, "fake", "Fake")
    second = await marks.save_section(session, paper.id, jobs["3 Conclusion"], line, "fake", "Fake")

    assert (len(first.marks), second.marks, second.dropped) == (1, [], 1)


async def test_decide_recolour_sets_kept_and_recoloured(session):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    mark = await add_mark(session, paper, chunks[METHOD])

    decided = await marks.decide(session, mark.id, None, "evidence")

    assert (decided.category, decided.state, decided.recoloured) == ("evidence", "kept", True)
    assert decided.decided_at is not None


async def test_decide_refusals(session):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    mark = await add_mark(session, paper, chunks[METHOD])

    cases = [
        (uuid.uuid4(), "kept", None, NotFound, "^mark_not_found$"),
        (mark.id, "maybe", None, InvalidInput, "^bad_state$"),
        (mark.id, None, "violet", InvalidInput, "^bad_category$"),
        (mark.id, None, None, InvalidInput, "^nothing_to_change$"),
        (mark.id, "kept", "claim", InvalidInput, "^one_change_at_a_time$"),
    ]
    for mark_id, state, category, error, match in cases:
        with pytest.raises(error, match=match):
            await marks.decide(session, mark_id, state, category)


async def test_list_hides_dropped_and_orders_by_reading(session):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    late = await add_mark(session, paper, chunks[CONCLUSION], quote="late sentence, six words long.")
    early = await add_mark(session, paper, chunks[METHOD], quote="early sentence, six words long.")
    await add_mark(session, paper, chunks[METHOD], state="dropped", quote="dropped sentence, six words.")

    found, sections = await marks.list_marks(session, paper.id)

    assert [m.id for m in found] == [early.id, late.id]
    assert sections == []


async def test_list_unknown_paper_is_not_found(session):
    with pytest.raises(NotFound):
        await marks.list_marks(session, uuid.uuid4())


async def test_fake_marks_reply_not_swallowed_by_notes_shortcut():
    prompt = "Passages.\n\n[C1] (p.2)\nThe notes say this.\n\nQuestion: notes on the paper?"

    tokens = fake_tokens(marks.SYSTEM_PROMPT, prompt)

    assert tokens[0].startswith("Claim:")
