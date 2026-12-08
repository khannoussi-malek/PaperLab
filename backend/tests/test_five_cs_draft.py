"""The five Cs draft's run (M81 §6): the prompt's kept marks, the saved draft, the latest draft and save-as-note."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import pytest
from sqlalchemy import delete, select
from test_sections import paper_with_headings

from app.core.notes import five_cs_draft, notes
from app.core.notes.checks import prepare_check
from app.core.papers import marks
from app.domain.errors import Conflict
from app.models import LLMOutput, NoteKind, PaperMark, Provenance
from app.providers.llm_fake import FakeLLM

pytestmark = pytest.mark.anyio

HEADINGS = ["Abstract", "1 Introduction", "2 Method", "3 Results"]
TEXTS = ["Abstract text.", "Intro text.", "Method text.", "Results text."]
QUOTES = [
    "The gated memory bank keeps recall stable across long documents.",
    "Recall was measured on three benchmarks for every reader.",
    "Each reader studies one paper at a time with notes.",
]
CATEGORIES = ["claim", "evidence", "question"]
BODY = (
    "Category: A study whose marks describe one approach\nContext:\nCorrectness:\n"
    "Contributions: The approach and its evaluation\nClarity:"
)


async def add_mark(session, paper, chunk, quote, category="claim", state="kept"):
    mark = PaperMark(
        paper_id=paper.id, chunk_id=chunk.id, section_chunk_id=chunk.id, category=category, quote=quote,
        page=chunk.page, bbox=[[72, 100, 540, 120]], state=state,
    )  # fmt: skip
    session.add(mark)
    await session.commit()
    return mark


async def three_kept(session):
    """A paper with three kept marks in the Intro, Method and Results chunks, in that reading order."""
    paper, chunks = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    kept = [
        await add_mark(session, paper, chunk, quote, category)
        for chunk, quote, category in zip(chunks[1:], QUOTES, CATEGORIES)
    ]  # fmt: skip
    return paper, chunks, kept


async def draft(session, prep):
    """Runs the fake model over the prepared draft and saves what it kept."""
    lines = five_cs_draft.DraftLines(FakeLLM(), prep)
    async for _ in lines.stream(prep.prepared.system, prep.prepared.prompt):
        pass
    return await five_cs_draft.save_draft(session, prep, lines, "fake", "Fake")


async def test_prompt_carries_only_kept_marks_in_reading_order(session):
    paper, chunks, kept = await three_kept(session)
    await add_mark(session, paper, chunks[0], "Suggested sentence nobody kept at all.", state="suggested")
    await add_mark(session, paper, chunks[1], "Dropped sentence nobody wanted here.", state="dropped")

    prep = await five_cs_draft.prepare_draft(session, paper.id)

    prompt = prep.prepared.prompt
    assert f'[M1] Claim (p.2): "{QUOTES[0]}"' in prompt
    assert f'[M2] Evidence (p.3): "{QUOTES[1]}"' in prompt
    assert f'[M3] Research question (p.4): "{QUOTES[2]}"' in prompt
    assert prompt.index("[M1]") < prompt.index("[M2]") < prompt.index("[M3]") and "[M4]" not in prompt
    assert "Suggested sentence" not in prompt and "Dropped sentence" not in prompt
    assert prep.mark_ids == [mark.id for mark in kept] and prep.prepared.sources == []


async def test_fewer_than_three_kept_marks_is_a_conflict(session):
    paper, chunks = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    for chunk in chunks[1:3]:
        await add_mark(session, paper, chunk, "A kept sentence with enough words here.")
    for chunk in chunks[:4] * 2:
        await add_mark(session, paper, chunk, "A suggested sentence with enough words.", state="suggested")

    with pytest.raises(Conflict, match="^no_kept_marks$"):
        await five_cs_draft.prepare_draft(session, paper.id)


async def test_not_ready_conflict(session):
    paper, chunks = await paper_with_headings(session, HEADINGS, texts=TEXTS, status="embedding")

    with pytest.raises(Conflict, match="^paper_not_ready$"):
        await five_cs_draft.prepare_draft(session, paper.id)


async def test_save_draft_maps_citations_to_mark_ids(session):
    paper, chunks, kept = await three_kept(session)
    prep = await five_cs_draft.prepare_draft(session, paper.id)
    lines = five_cs_draft.DraftLines(FakeLLM(), prep)
    async for _ in lines.stream(prep.prepared.system, prep.prepared.prompt):
        pass
    output_id = await five_cs_draft.save_draft(session, prep, lines, "fake", "Fake")

    contributions = next(line for line in lines.filter.lines if line.c == "contributions")
    assert [line.c for line in lines.filter.lines] == ["category", "context", "correctness", "contributions"]
    assert (lines.filter.dropped, contributions.mark_ids) == (1, [kept[0].id, kept[2].id])
    output = await session.get(LLMOutput, output_id)
    assert output.kind == "five_cs_draft" and output.prompt_version == five_cs_draft.PROMPT_VERSION
    assert output.check_result["dropped"] == 1
    assert output.check_result["marks"] == [str(mark.id) for mark in kept]
    assert output.check_result["lines"][3]["mark_ids"] == [str(kept[0].id), str(kept[2].id)]
    assert output.source_chunks == [mark.chunk_id for mark in kept]


async def test_latest_draft_is_the_newest(session):
    paper, _, _ = await three_kept(session)
    prep = await five_cs_draft.prepare_draft(session, paper.id)
    await draft(session, prep)
    second = await draft(session, prep)

    view = await five_cs_draft.latest_draft(session, paper.id)

    assert view.output_id == second and view.n_marks == 3 and view.stale is False
    assert [line.c for line in view.lines] == ["category", "context", "correctness", "contributions"]


async def test_save_note_body_kind_provenance_and_no_embed(session, monkeypatch):
    queued = []

    async def recorder(*note_ids):
        queued.append(note_ids)

    monkeypatch.setattr(notes, "queue_embed", recorder)
    paper, _, _ = await three_kept(session)
    output_id = await draft(session, await five_cs_draft.prepare_draft(session, paper.id))

    view = await five_cs_draft.save_draft_note(session, paper.id, output_id, ["category", "contributions"])

    assert view.body == BODY
    assert (view.kind, view.provenance, view.source_id, view.paper_ids, view.anchors) == (
        NoteKind.FIVE_CS, Provenance.LLM, output_id, [paper.id], [],
    )  # fmt: skip
    assert queued == []


async def test_m22_check_refuses_the_draft_note(session):
    paper, _, _ = await three_kept(session)
    output_id = await draft(session, await five_cs_draft.prepare_draft(session, paper.id))
    view = await five_cs_draft.save_draft_note(session, paper.id, output_id, ["category"])

    with pytest.raises(Conflict, match="^not_your_text$"):
        await prepare_check(session, view.id)


async def test_save_refuses_when_a_cited_mark_was_dropped(session):
    paper, _, kept = await three_kept(session)
    output_id = await draft(session, await five_cs_draft.prepare_draft(session, paper.id))
    await marks.decide(session, kept[2].id, "dropped", None)

    with pytest.raises(Conflict, match="^draft_stale$"):
        await five_cs_draft.save_draft_note(session, paper.id, output_id, ["contributions"])
    assert (await five_cs_draft.latest_draft(session, paper.id)).stale is True


async def test_recolour_keeps_the_draft_fresh(session):
    paper, _, kept = await three_kept(session)
    output_id = await draft(session, await five_cs_draft.prepare_draft(session, paper.id))
    await marks.decide(session, kept[2].id, None, "evidence")

    view = await five_cs_draft.save_draft_note(session, paper.id, output_id, ["contributions"])

    assert view.body.startswith("Category:\nContext:\nCorrectness:\nContributions: The approach")
    assert (await five_cs_draft.latest_draft(session, paper.id)).stale is False


async def test_draft_is_stale_once_its_marks_are_gone(session):
    paper, _, _ = await three_kept(session)
    output_id = await draft(session, await five_cs_draft.prepare_draft(session, paper.id))
    await session.execute(delete(PaperMark).where(PaperMark.paper_id == paper.id))
    await session.commit()

    assert (await five_cs_draft.latest_draft(session, paper.id)).stale is True
    with pytest.raises(Conflict, match="^draft_stale$"):
        await five_cs_draft.save_draft_note(session, paper.id, output_id, ["category"])
    assert (await session.scalars(select(PaperMark))).all() == []


async def test_over_forty_kept_marks_still_reach_the_last_section(session):
    paper, chunks = await paper_with_headings(session, HEADINGS, texts=TEXTS)
    for i in range(42):
        await add_mark(session, paper, chunks[1], f"Intro claim number {i} about recall and memory.")
    await add_mark(session, paper, chunks[2], "The method keeps one memory bank per reader.")
    late = await add_mark(session, paper, chunks[3], "Results show recall stays stable at length.")

    prep = await five_cs_draft.prepare_draft(session, paper.id)

    assert len(prep.mark_ids) == 40 and late.id in prep.mark_ids
    assert "[M40]" in prep.prepared.prompt and "[M41]" not in prep.prepared.prompt
    assert late.quote in prep.prepared.prompt
