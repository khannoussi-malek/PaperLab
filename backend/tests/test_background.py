"""What this paper assumes (M81 §3): the run's prompt, passages and references, what a reply saves, the re-run rule."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import pytest
from sqlalchemy import func, insert, select, update
from test_briefs_api import HEADINGS
from test_sections import paper_with_headings

from app.core.papers import background
from app.domain.errors import Conflict
from app.models import ExternalRef, LLMOutput, ReadingPlanItem
from app.models.references import paper_references
from app.providers.llm_fake import FakeLLM

pytestmark = pytest.mark.anyio

TEXTS = ["Abstract text.", "Intro text.", "Method text.", "Conclusion text."]
CONCEPT, NO_SOURCE_CONCEPT = "prior work on this topic", "basic probability"
QUESTION = "What does the method assume about its inputs?"


async def add_ref(session, paper, title, position=1, direction="cites", authors=("Ann Lee",), year=2001):
    ref = ExternalRef(title=title, authors=list(authors), year=year)
    session.add(ref)
    await session.flush()
    await session.execute(
        insert(paper_references).values(
            paper_id=paper.id, ref_id=ref.id, direction=direction, position=position
        )
    )  # fmt: skip
    return ref


async def paper_with_refs(session, *titles):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    refs = [await add_ref(session, paper, title, position=i) for i, title in enumerate(titles, start=1)]
    await session.commit()
    return paper, refs


async def run_lines(prep, existing=()):
    lines = background.BackgroundLines(FakeLLM(), prep, list(existing))
    async for _ in lines.stream(prep.prepared.system, prep.prepared.prompt):
        pass
    return lines


async def items_of(session, paper_id):
    query = select(ReadingPlanItem).where(ReadingPlanItem.paper_id == paper_id)
    return list((await session.scalars(query)).all())


async def test_prompt_lists_cited_refs_in_position_order(session):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    await add_ref(session, paper, "Second cited", position=2)
    await add_ref(session, paper, "First cited", position=1)
    await add_ref(session, paper, "Third cited", position=3)
    await add_ref(session, paper, "Only cited by", position=1, direction="cited_by")
    await session.commit()

    prep = await background.prepare_background(session, paper.id)

    prompt = prep.prepared.prompt
    assert "[R1] First cited (Ann Lee, 2001)" in prompt
    assert prompt.index("[R1] First cited") < prompt.index("[R2] Second cited") < prompt.index("[R3] Third cited")
    assert "[R4]" not in prompt and "Only cited by" not in prompt
    assert prep.ref_ids and len(prep.ref_ids) == 3


async def test_prompt_lists_at_most_80_refs(session):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    for position in range(1, 86):
        await add_ref(session, paper, f"Ref number {position}", position=position)
    await session.commit()

    prep = await background.prepare_background(session, paper.id)

    assert "[R80] Ref number 80" in prep.prepared.prompt
    assert "[R81]" not in prep.prepared.prompt
    assert len(prep.ref_ids) == background.MAX_REFS


async def test_passages_are_the_opening_sections(session):
    headings = ["Abstract", "1 Introduction", "2 Method", "3 Method details", "References"]
    texts = ["Abstract text.", "Intro text.", "Method text.", "Second method text.", "Back text."]
    paper, _ = await paper_with_headings(session, headings, texts=texts)

    prep = await background.prepare_background(session, paper.id)

    assert all(text in prep.prepared.prompt for text in ("Abstract text.", "Intro text.", "Method text."))
    assert "Second method text." not in prep.prepared.prompt
    assert "Back text." not in prep.prepared.prompt
    assert prep.passages == ["Abstract text.", "Intro text.", "Method text."]


async def test_no_references_only_no_source_survives(session):
    paper, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    prep = await background.prepare_background(session, paper.id)

    assert background.NO_REFS in prep.prepared.prompt
    lines = await run_lines(prep)
    output_id = await background.save_background(session, prep, lines, "fake", "Fake")

    saved = {(i.kind, i.text, i.ref_id) for i in await items_of(session, paper.id)}
    assert saved == {("background", NO_SOURCE_CONCEPT, None), ("question", QUESTION, None)}
    assert output_id is not None
    assert "[R1]" not in str(saved) and "[R99]" in lines.raw


async def test_save_maps_rk_to_ref_and_writes_output(session):
    paper, refs = await paper_with_refs(session, "Prior ref one", "Prior ref two", "Prior ref three")
    prep = await background.prepare_background(session, paper.id)
    lines = await run_lines(prep)

    output_id = await background.save_background(session, prep, lines, "fake", "Fake")

    by_text = {i.text: i for i in await items_of(session, paper.id)}
    assert by_text[CONCEPT].ref_id == refs[0].id
    assert (by_text[CONCEPT].state, by_text[CONCEPT].provenance) == ("kept", "llm")
    assert (by_text[QUESTION].kind, by_text[QUESTION].state, by_text[QUESTION].provenance) == (
        "question", "suggested", "llm",
    )  # fmt: skip
    output = await session.get(LLMOutput, output_id)
    assert output.kind == "background" and output.prompt_version == background.PROMPT_VERSION
    assert output.check_result == {"kept": 3, "dropped": 1, "refs": 3}
    assert all(i.output_id == output_id for i in by_text.values())


async def test_rerun_keeps_reader_items_and_skips_repeats(session):
    paper, _ = await paper_with_refs(session, "Prior ref one", "Prior ref two", "Prior ref three")
    first = await background.prepare_background(session, paper.id)
    await background.save_background(session, first, await run_lines(first), "fake", "Fake")
    before = {i.text: i for i in await items_of(session, paper.id)}
    await session.execute(
        update(ReadingPlanItem).where(ReadingPlanItem.id == before[CONCEPT].id).values(mark="look_up")
    )
    human = ReadingPlanItem(paper_id=paper.id, kind="question", text="Why is recall measured so?",
                            provenance="human", state="kept")  # fmt: skip
    kept_ai = ReadingPlanItem(paper_id=paper.id, kind="question", text="Why is the cut at ten?",
                              provenance="llm", state="kept")  # fmt: skip
    edited = ReadingPlanItem(paper_id=paper.id, kind="background", text="beam search, edited",
                             provenance="llm_edited", state="kept")  # fmt: skip
    ticked = ReadingPlanItem(paper_id=paper.id, kind="background", text="greedy decoding",
                             provenance="llm", state="kept", done_at=func.now())  # fmt: skip
    session.add_all([human, kept_ai, edited, ticked])
    await session.commit()

    again = await background.prepare_background(session, paper.id)
    existing = await background.existing_texts(session, paper.id)
    await background.save_background(session, again, await run_lines(again, existing), "fake", "Fake")

    after = {i.text: i for i in await items_of(session, paper.id)}
    assert after[CONCEPT].id == before[CONCEPT].id and after[CONCEPT].mark == "look_up"
    assert after["Why is recall measured so?"].id == human.id
    # a kept AI question, an edited AI concept and a ticked-done concept are the reader's now: a re-run keeps them
    for survivor in (kept_ai, edited, ticked):
        assert after[survivor.text].id == survivor.id
    assert after[QUESTION].id != before[QUESTION].id and after[QUESTION].state == "suggested"
    assert after[NO_SOURCE_CONCEPT].id != before[NO_SOURCE_CONCEPT].id
    assert sum(1 for i in await items_of(session, paper.id) if i.text == CONCEPT) == 1


async def test_not_ready_and_no_pdf_conflicts(session):
    not_ready, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS, status="embedding")
    no_pdf, _ = await paper_with_headings(session, HEADINGS, texts=TEXTS, has_pdf=False)

    with pytest.raises(Conflict, match="^paper_not_ready$"):
        await background.prepare_background(session, not_ready.id)
    with pytest.raises(Conflict, match="^needs_full_text$"):
        await background.prepare_background(session, no_pdf.id)


async def test_stream_yields_only_kept_lines(session):
    paper, _ = await paper_with_refs(session, "Prior ref one", "Prior ref two", "Prior ref three")
    prep = await background.prepare_background(session, paper.id)
    lines = background.BackgroundLines(FakeLLM(), prep, [])

    yielded = "".join([text async for text in lines.stream(prep.prepared.system, prep.prepared.prompt)])

    assert yielded == (f"Assumes: {CONCEPT} [R1]\nAssumes: {NO_SOURCE_CONCEPT} (no source)\nAsk: {QUESTION}\n")
    assert "[R99]" in lines.raw and "[R99]" not in yielded
