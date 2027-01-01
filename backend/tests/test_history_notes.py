"""Notes keep their history (M42.1): every way of making a note is recorded, an edit is recorded once, and deleting a
note erases the words its entries kept."""

# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import json
import uuid

import pytest
from sqlalchemy import insert, select, text
from test_chart_notes import REGION, bar, make_paper, two_columns
from test_citations_import_apply import doi, entry, held
from test_five_cs_draft import draft as draft_five
from test_five_cs_draft import three_kept
from test_library import chunked_paper
from test_notes_import import md
from test_nuggets import suggest
from test_open_problems import draft as draft_problems
from test_open_problems import with_nugget_and_assumption
from test_promote import make_answer
from test_quiz_api import seed_round
from test_quiz_notes import HEADINGS, LINE_GOT, LINE_MISSED, METHOD, seed_check
from test_sections import paper_with_headings
from test_suggestions import answer_on
from test_workspace_package_import import _import, _package, _paper

from app.core.citations import citations_import_apply as cia
from app.core.citations import citations_import_notes
from app.core.history import people
from app.core.history.record import check_series
from app.core.notes import (
    ai_notes,
    charts,
    datasets,
    figure_notes,
    five_cs_draft,
    note_charts,
    notes,
    notes_markdown,
    nuggets,
    open_problems,
    quiz_notes,
)
from app.core.papers import papers
from app.domain.errors import Conflict
from app.models import HistoryEntry, HistorySeries, HistoryText, Note, Paper, Provenance, note_papers

pytestmark = pytest.mark.anyio
ANCHOR_BOX = [(72.0, 100.0, 300.0, 120.0)]


async def my_entries(session) -> list[HistoryEntry]:
    """Every entry of the person's notes series, in order, as the check reads them."""
    me = await people.me(session)
    query = (
        select(HistoryEntry)
        .join(HistorySeries, HistorySeries.id == HistoryEntry.series_id)
        .where(HistorySeries.person == me.id, HistorySeries.workspace_id.is_(None))
        .order_by(HistoryEntry.number)
    )
    return list(await session.scalars(query))


async def my_texts(session, entries) -> dict[uuid.UUID, HistoryText]:
    rows = await session.scalars(select(HistoryText).where(HistoryText.entry_id.in_([e.id for e in entries])))
    return {t.entry_id: t for t in rows}


async def entries_of(session, note_id) -> list[tuple[str, str | None]]:
    """(kind, kept text) of each entry about the note, oldest first. The text is None once erased."""
    query = (
        select(HistoryEntry.kind, HistoryText.text)
        .outerjoin(HistoryText, HistoryText.entry_id == HistoryEntry.id)
        .where(HistoryEntry.note_id == note_id)
        .order_by(HistoryEntry.number)
    )
    return [(kind, kept) for kind, kept in (await session.execute(query)).all()]


async def kinds(session, note_id) -> list[str]:
    return [kind for kind, _ in await entries_of(session, note_id)]


async def every_text(session, tables) -> str:
    """Every row of these tables as JSON text, so a word kept anywhere shows up."""
    rows = []
    for table in tables:
        rows += [row[0] for row in await session.execute(text(f"select row_to_json(t)::text from {table} t"))]
    return "\n".join(rows)


async def anchor_for(session, paper: Paper, quote: str = "a quote") -> notes.Anchor:
    return notes.Anchor(paper_id=paper.id, page=1, bbox=ANCHOR_BOX, quoted_text=quote)


async def new_paper(session, title="History paper") -> Paper:
    paper = Paper(title=title, file_path="/nonexistent.pdf", status="ready", page_count=3)
    session.add(paper)
    await session.commit()
    return paper


async def note_with_text(session, body: str) -> Note:
    """A note made directly in the table, with no history entry (as a note from before history was kept)."""
    note = Note(body=body, provenance=Provenance.HUMAN)
    session.add(note)
    await session.commit()
    return note


async def ids_with_body(session, body: str) -> list[uuid.UUID]:
    return list(await session.scalars(select(Note.id).where(Note.body == body)))


# ---- every way of making a note ----


async def make_human(session, pdf_dir, tmp_path):
    paper = await new_paper(session)
    return [(await notes.create_human_note(session, "human body", await anchor_for(session, paper))).id]


async def make_figure(session, pdf_dir, tmp_path):
    paper = await new_paper(session)
    view = await figure_notes.create_figure_note(session, paper.id, 1, (72.0, 100.0, 300.0, 120.0), "figure body")
    return [view.id]


async def make_paper_note(session, pdf_dir, tmp_path):
    paper = await new_paper(session)
    return [(await notes.create_paper_note(session, paper.id, "paper body")).id]


async def make_chart_note(session, pdf_dir, tmp_path):
    paper = await make_paper(session)
    table = await datasets.create_dataset(
        session, "Table 1", "table", two_columns(("A", "90.9"), page=7),
        datasets.TableSource(paper_id=paper.id, page=7, region=REGION),
    )  # fmt: skip
    chart = await charts.create_chart(session, "F1", bar(table))
    anchors = await charts.chart_anchors(session, chart.id)
    return [(await note_charts.create_chart_note(session, chart.id, anchors)).id]


async def make_promoted(session, pdf_dir, tmp_path):
    output, chunks = await make_answer(session)
    return [(await ai_notes.promote_llm_fragment(session, output.id, "Layers stack [C2].", [chunks[1].id])).id]


async def make_suggestion(session, pdf_dir, tmp_path):
    output_id, *_ = await answer_on(session)
    return [(await ai_notes.save_suggestion(session, output_id, 0)).id]


async def make_llm(session, pdf_dir, tmp_path):
    paper, _, _ = await chunked_paper(session, tmp_path, title="LLM note paper")
    view = await ai_notes.create_llm_note(session, paper.id, "Claims can be checked.", "The model cites each passage")
    return [view.id]


async def make_nugget(session, pdf_dir, tmp_path):
    paper, _, _ = await three_kept(session)
    output_id, _ = await suggest(session, paper)
    return [(await nuggets.keep_nugget(session, paper.id, output_id, 0)).id]


async def make_problem(session, pdf_dir, tmp_path):
    paper, _, _ = await with_nugget_and_assumption(session)
    output_id, _ = await draft_problems(session, paper)
    return [(await open_problems.keep_problem(session, paper.id, output_id, 0)).id]


async def make_five_cs(session, pdf_dir, tmp_path):
    paper, _, _ = await three_kept(session)
    output_id = await draft_five(session, await five_cs_draft.prepare_draft(session, paper.id))
    return [(await five_cs_draft.save_draft_note(session, paper.id, output_id, ["category"])).id]


async def make_section(session, pdf_dir, tmp_path):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    round_ = await seed_round(session, paper, chunks[METHOD], 0)
    await seed_check(session, round_, [LINE_GOT, LINE_MISSED], chunks[METHOD])
    return [(await quiz_notes.save_section_note(session, paper.id, chunks[METHOD].id)).id]


async def make_markdown(session, pdf_dir, tmp_path):
    await notes_markdown.import_files(session, [md("m.md", "Markdown body line.")])
    return await ids_with_body(session, "Markdown body line.")


async def make_citation(session, pdf_dir, tmp_path):
    paper = await held(session, pdf_dir, "cited", doi=doi("cited"))
    await cia.apply(session, [entry("cited", doi=doi("cited"), notes=["Citation body."])],
                    options=cia.ImportOptions(fetch_free_pdfs=False))  # fmt: skip
    return [view.id for view in await notes.list_notes(session, paper_id=paper.id)]


async def make_package(session, pdf_dir, tmp_path):
    package = _package(
        papers=[_paper("p1", "Package paper")],
        notes=[{"key": "n1", "body": "Package body.", "provenance": "human", "color": "#facc15", "kind": None,
                "created_at": None, "updated_at": None, "papers": ["p1"], "highlights": []}],
    )  # fmt: skip
    await _import(session, package)
    return await ids_with_body(session, "Package body.")


CREATORS = [
    make_human, make_figure, make_paper_note, make_chart_note, make_promoted, make_suggestion, make_llm,
    make_nugget, make_problem, make_five_cs, make_section, make_markdown, make_citation, make_package,
]  # fmt: skip


@pytest.mark.parametrize("make", CREATORS, ids=lambda f: f.__name__)
async def test_every_way_to_make_a_note_is_recorded(session, pdf_dir, tmp_path, make):
    note_ids = await make(session, pdf_dir, tmp_path)
    assert note_ids, "the writer made no note"
    for note_id in note_ids:
        note = await session.get(Note, note_id)
        [(kind, kept)] = await entries_of(session, note_id)
        assert kind == "note.created"
        assert json.loads(kept)["body"] == note.body


# ---- edits and deletes ----


async def test_an_old_note_keeps_its_first_text_when_edited(session):
    old = await note_with_text(session, "old words")
    await notes.update_note(session, old.id, body="new words")
    assert await entries_of(session, old.id) == [("note.before", '{"body": "old words", "quotes": []}'),
                                                 ("note.edited", '{"body": "new words", "quotes": []}')]  # fmt: skip


async def test_an_edit_that_changes_nothing_records_nothing(session):
    paper = await new_paper(session)
    note = await notes.create_paper_note(session, paper.id, "same words")
    before = len(await my_entries(session))
    await notes.update_note(session, note.id, body="same words", color=note.color)
    assert len(await my_entries(session)) == before


async def test_deleting_a_note_erases_its_words_everywhere(session):
    paper = await new_paper(session)
    note = await notes.create_human_note(session, "ZEBRA-1", await anchor_for(session, paper, "ZEBRA-2"))
    await notes.update_note(session, note.id, body="ZEBRA-3")
    await notes.delete_note(session, note.id)

    assert await kinds(session, note.id) == ["note.created", "note.edited", "note.deleted"]
    tables = list(await session.scalars(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")))
    assert {"history_texts", "notes", "llm_outputs"} <= set(tables)
    assert "ZEBRA" not in await every_text(session, tables)
    entries = await my_entries(session)
    check_series((await people.me(session)).person_id, entries, await my_texts(session, entries))


async def test_a_note_without_any_entry_still_gets_a_deleted_entry(session):
    old = await note_with_text(session, "gone words")
    await notes.delete_note(session, old.id)
    assert await kinds(session, old.id) == ["note.deleted"]


async def test_saving_the_same_suggestion_twice_records_it_once(session):
    output_id, *_ = await answer_on(session)
    first = await ai_notes.save_suggestion(session, output_id, 0)
    before = len(await my_entries(session))
    with pytest.raises(Conflict, match="^already_saved$"):  # the writer refuses a second save, as it always has
        await ai_notes.save_suggestion(session, output_id, 0)
    assert len(await my_entries(session)) == before
    assert await kinds(session, first.id) == ["note.created"]


async def test_promoting_the_same_fragment_twice_records_it_once(session):
    output, chunks = await make_answer(session)
    first = await ai_notes.promote_llm_fragment(session, output.id, "Layers stack [C2].", [chunks[1].id])
    before = len(await my_entries(session))
    again = await ai_notes.promote_llm_fragment(session, output.id, "Layers stack [C2].", [chunks[1].id])
    assert again.id == first.id
    assert len(await my_entries(session)) == before


async def test_a_discarded_import_leaves_no_words_behind(session, pdf_dir):
    paper = await held(session, pdf_dir, "discarded", doi=doi("discarded"))
    await cia._file(session, paper.id, entry("discarded", notes=["Secret discarded words."]), None)
    assert await kinds(session, (await notes.list_notes(session, paper_id=paper.id))[0].id) == ["note.created"]

    await citations_import_notes._discard(session, paper.id)

    dump = await every_text(session, ["history_entries", "history_texts", "notes", "note_anchors"])
    assert "Secret discarded words" not in dump
    assert "Secret" not in await every_text(session, ["history_texts"])


async def test_an_entry_says_what_the_note_was_and_where(session):
    """The facts around the words: enough to show a colour change, and a deletion on the right paper."""
    paper = await papers.create_metadata_paper(session, {"title": "Facts"}, "crossref")
    note = Note(body="old", provenance="human", color="#facc15")  # from before history was kept
    session.add(note)
    await session.flush()
    await session.execute(insert(note_papers).values(note_id=note.id, paper_id=paper.id))
    await session.commit()

    await notes.update_note(session, note.id, color="#60a5fa", kind="summary")
    await notes.delete_note(session, note.id)

    entries = await session.scalars(
        select(HistoryEntry).where(HistoryEntry.note_id == note.id).order_by(HistoryEntry.number)
    )
    on_paper = {"papers": [str(paper.id)]}
    assert [(e.kind, json.loads(e.signed)["content"]) for e in entries] == [
        ("note.before", {**on_paper, "kind": None, "color": "#facc15", "provenance": "human"}),
        ("note.edited", {**on_paper, "kind": "summary", "color": "#60a5fa", "provenance": "human"}),
        ("note.deleted", on_paper),
    ]
