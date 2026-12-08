"""The nuggets draft (M83 §1): the prompt, the saved draft, keeping a line as a nugget note, and dropping one."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import pytest
from sqlalchemy import select, update
from test_five_cs_draft import QUOTES, add_mark, three_kept
from test_sections import paper_with_headings

from app.core.notes import nuggets
from app.domain.errors import Conflict, NotFound
from app.models import LLMOutput, Note, NoteKind, PaperMark, Provenance, note_anchors
from app.providers.llm_fake import FAKE_NUGGETS_TOKENS, FakeLLM

pytestmark = pytest.mark.anyio

HEADINGS = ["Abstract", "1 Introduction", "2 Method", "3 Results"]
CLAIM = "Claim: one memory store holds recall steady on long texts"
METHOD = "Method: recall is checked on several benchmarks"


async def suggest(session, paper):
    """Prepares, runs the fake model and saves the draft; returns (output id, the streamed tokens)."""
    prep = await nuggets.prepare_nuggets(session, paper.id)
    lines = nuggets.NuggetLines(FakeLLM(), prep)
    tokens = [token async for token in lines.stream(prep.prepared.system, prep.prepared.prompt)]
    return await nuggets.save_nuggets(session, prep, lines, "fake", "Fake"), tokens


async def test_prepare_needs_three_kept_marks(session):
    paper, chunks = await paper_with_headings(session, HEADINGS, texts=["a.", "b.", "c.", "d."])
    for chunk in chunks[1:3]:
        await add_mark(session, paper, chunk, "A kept sentence with enough words here.")
    with pytest.raises(Conflict, match="no_kept_marks"):
        await nuggets.prepare_nuggets(session, paper.id)


async def test_a_run_saves_the_kept_lines_and_the_raw_reply_stays_on_the_server(session):
    paper, _, kept = await three_kept(session)
    output_id, tokens = await suggest(session, paper)

    assert tokens == [f"{CLAIM} [M1]\n", f"{METHOD} [M2][M3]\n"]
    output = await session.get(LLMOutput, output_id)
    assert output.content == "".join(FAKE_NUGGETS_TOKENS)
    assert output.check_result["dropped"] == 1 and output.check_result["dropped_lines"] == []
    view = await nuggets.latest_nuggets(session, paper.id)
    assert [(line.type, line.state, [(m.id, m.k) for m in line.marks]) for line in view.lines] == [
        ("claim", "offered", [(kept[0].id, 1)]),
        ("method", "offered", [(kept[1].id, 2), (kept[2].id, 3)]),
    ]
    assert view.n_marks == 3 and not view.stale


async def test_keep_saves_one_nugget_note_anchored_at_its_marks(session):
    paper, chunks, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)

    view = await nuggets.keep_nugget(session, paper.id, output_id, 0)

    note = await session.get(Note, view.id)
    assert (note.kind, note.provenance, note.body) == (NoteKind.NUGGET, Provenance.LLM, CLAIM)
    assert (note.source_id, note.source_block) == (output_id, 0)
    assert [(a.page, a.quoted_text) for a in view.anchors] == [(chunks[1].page, QUOTES[0])]
    latest = await nuggets.latest_nuggets(session, paper.id)
    assert (latest.lines[0].state, latest.lines[0].note_id) == ("kept", view.id)


async def test_keeping_twice_returns_the_same_note(session):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    first = await nuggets.keep_nugget(session, paper.id, output_id, 1)
    second = await nuggets.keep_nugget(session, paper.id, output_id, 1)
    assert first.id == second.id
    assert len((await session.scalars(select(Note).where(Note.source_id == output_id))).all()) == 1


async def test_two_marks_on_one_spot_make_one_anchor(session):
    paper, _, kept = await three_kept(session)
    await session.execute(
        update(PaperMark).where(PaperMark.id == kept[2].id).values(page=kept[1].page, bbox=kept[1].bbox)
    )
    await session.commit()
    output_id, _ = await suggest(session, paper)

    view = await nuggets.keep_nugget(session, paper.id, output_id, 1)

    rows = (await session.execute(select(note_anchors).where(note_anchors.c.note_id == view.id))).all()
    assert len(rows) == 1


async def test_keep_after_a_cited_mark_is_dropped_is_stale(session):
    paper, _, kept = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    await session.execute(update(PaperMark).where(PaperMark.id == kept[0].id).values(state="dropped"))
    await session.commit()

    assert (await nuggets.latest_nuggets(session, paper.id)).stale
    with pytest.raises(Conflict, match="draft_stale"):
        await nuggets.keep_nugget(session, paper.id, output_id, 0)
    await nuggets.keep_nugget(session, paper.id, output_id, 1)  # its own marks are still kept


async def test_drop_survives_a_reload_and_a_new_draft_starts_clean(session):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)

    paper_id = paper.id
    await nuggets.drop_nugget(session, paper_id, output_id, 1)
    session.expire_all()

    assert [line.state for line in (await nuggets.latest_nuggets(session, paper_id)).lines] == ["offered", "dropped"]
    await session.refresh(paper)
    await suggest(session, paper)
    assert [line.state for line in (await nuggets.latest_nuggets(session, paper_id)).lines] == ["offered", "offered"]


async def test_a_kept_line_cannot_be_dropped(session):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    await nuggets.keep_nugget(session, paper.id, output_id, 0)
    with pytest.raises(Conflict, match="line_kept"):
        await nuggets.drop_nugget(session, paper.id, output_id, 0)


async def test_marks_backing_a_kept_nugget_are_backed_in_the_next_draft(session):
    paper, _, kept = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    await nuggets.keep_nugget(session, paper.id, output_id, 0)

    prep = await nuggets.prepare_nuggets(session, paper.id)
    assert prep.backed == {kept[0].id}
    _, tokens = await suggest(session, paper)
    assert tokens == [f"{METHOD} [M2][M3]\n"]  # the claim rests only on a backed mark


async def test_deleting_the_note_offers_the_line_again(session):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    view = await nuggets.keep_nugget(session, paper.id, output_id, 0)
    await session.delete(await session.get(Note, view.id))
    await session.commit()

    assert (await nuggets.latest_nuggets(session, paper.id)).lines[0].state == "offered"
    assert (await nuggets.prepare_nuggets(session, paper.id)).backed == frozenset()


async def test_an_unknown_draft_or_line_is_not_found(session):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    with pytest.raises(NotFound, match="line_not_found"):
        await nuggets.keep_nugget(session, paper.id, output_id, 5)
    other, _ = await paper_with_headings(session, HEADINGS, texts=["a.", "b.", "c.", "d."])
    with pytest.raises(NotFound, match="draft_not_found"):
        await nuggets.drop_nugget(session, other.id, output_id, 0)


async def test_a_line_shows_its_marks_quotes_even_after_a_mark_is_dropped(session):
    paper, _, kept = await three_kept(session)
    await suggest(session, paper)
    await session.execute(update(PaperMark).where(PaperMark.id == kept[0].id).values(state="dropped"))
    await session.commit()

    line = (await nuggets.latest_nuggets(session, paper.id)).lines[0]

    assert [(m.id, m.quote, m.kept) for m in line.marks] == [(kept[0].id, QUOTES[0], False)]


async def test_a_kept_nugget_whose_kind_changed_still_settles_its_line(session):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    view = await nuggets.keep_nugget(session, paper.id, output_id, 0)
    await session.execute(update(Note).where(Note.id == view.id).values(kind=NoteKind.SUMMARY))
    await session.commit()

    assert (await nuggets.latest_nuggets(session, paper.id)).lines[0].state == "kept"
    assert (await nuggets.keep_nugget(session, paper.id, output_id, 0)).id == view.id
    with pytest.raises(Conflict, match="line_kept"):
        await nuggets.drop_nugget(session, paper.id, output_id, 0)


async def test_keeping_a_dropped_line_keeps_it(session):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    await nuggets.drop_nugget(session, paper.id, output_id, 0)  # then a stale tab keeps it: keeping wins
    await nuggets.keep_nugget(session, paper.id, output_id, 0)
    assert (await nuggets.latest_nuggets(session, paper.id)).lines[0].state == "kept"


async def test_two_marks_on_one_spot_with_int_and_float_boxes_make_one_anchor(session):
    paper, _, kept = await three_kept(session)
    await session.execute(update(PaperMark).where(PaperMark.id == kept[1].id).values(bbox=[[72, 100, 540, 120]]))
    await session.execute(
        update(PaperMark)
        .where(PaperMark.id == kept[2].id)
        .values(page=kept[1].page, bbox=[[72.0, 100.0, 540.0, 120.0]])
    )
    await session.commit()
    output_id, _ = await suggest(session, paper)

    view = await nuggets.keep_nugget(session, paper.id, output_id, 1)

    assert len(view.anchors) == 1
