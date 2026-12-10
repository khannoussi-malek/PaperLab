"""References rank by the reader's own notes only, and say when their closest note is a nugget (M83, §5)."""

import math
from datetime import datetime, timezone

import pytest
from conftest import unit_vector
from sqlalchemy import delete

from app.core.citations import reference_listing
from app.core.notes.ai_notes import MCP_OUTPUT_KIND
from app.models import ExternalRef, LLMOutput, Note, NoteEmbedding, Paper, note_papers, paper_references

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

TITLE = unit_vector("a reference title")


def at(similarity: float, base: list[float] = TITLE) -> list[float]:
    """A unit vector whose cosine similarity to `base` is `similarity`."""
    other = unit_vector("somewhere else")
    dot = sum(a * b for a, b in zip(other, base))
    side = [o - dot * t for o, t in zip(other, base)]
    norm = math.sqrt(sum(x * x for x in side))
    rest = math.sqrt(1 - similarity**2)
    return [similarity * t + rest * s / norm for t, s in zip(base, side)]


@pytest.fixture
async def library(session):
    for model in (paper_references, NoteEmbedding, ExternalRef, Note):
        await session.execute(delete(model))
    return session


async def setup_reference(session, title="A cited work") -> tuple[Paper, ExternalRef]:
    paper = Paper(file_path="/nonexistent.pdf", title="The reader's paper")
    ref = ExternalRef(title=title, title_embedding=TITLE, title_embed_model="test")
    session.add_all([paper, ref])
    await session.flush()
    await session.execute(
        paper_references.insert(), [{"paper_id": paper.id, "ref_id": ref.id, "direction": "cites", "position": 0}]
    )
    return paper, ref


async def add_note(session, paper, body, vector, kind=None, provenance="human", source_id=None) -> Note:
    note = Note(body=body, provenance=provenance, kind=kind, source_id=source_id)
    session.add(note)
    await session.flush()
    await session.execute(note_papers.insert(), [{"note_id": note.id, "paper_id": paper.id}])
    session.add(
        NoteEmbedding(note_id=note.id, embedding=vector, embed_model="test", noted_at=datetime.now(timezone.utc))
    )
    await session.flush()
    return note


async def only_row(session, paper):
    (row,) = (await reference_listing.listing(session, paper.id, "cites")).rows
    return row


async def test_a_close_nugget_touches_the_reference_with_its_first_ten_words(library):
    paper, _ = await setup_reference(library)
    body = "Retrieval quality matters more than model size for answering questions over long papers"
    nugget = await add_note(library, paper, body, at(0.9), kind="nugget")

    row = await only_row(library, paper)

    assert row.touches == reference_listing.NuggetTouch(
        note_id=nugget.id,
        paper_id=paper.id,
        text="Retrieval quality matters more than model size for answering questions…",
    )


async def test_a_short_nugget_keeps_its_text_whole(library):
    paper, _ = await setup_reference(library)
    await add_note(library, paper, "Small models   suffice.", at(0.9), kind="nugget")

    assert (await only_row(library, paper)).touches.text == "Small models suffice."


async def test_no_touch_when_the_closest_note_is_not_a_nugget(library):
    paper, _ = await setup_reference(library)
    await add_note(library, paper, "a nugget, close", at(0.8), kind="nugget")
    await add_note(library, paper, "an ordinary note, closer", at(0.95))

    assert (await only_row(library, paper)).touches is None


async def test_no_touch_below_the_threshold(library):
    paper, _ = await setup_reference(library)
    await add_note(library, paper, "a distant nugget", at(reference_listing.NUGGET_TOUCH - 0.1), kind="nugget")

    assert (await only_row(library, paper)).touches is None


async def test_an_mcp_written_note_neither_ranks_nor_touches(library):
    paper, _ = await setup_reference(library, "Under the MCP note")
    reader_note = unit_vector("the reader's own note")
    other_ref = ExternalRef(
        title="Near the reader's note", title_embedding=at(0.8, reader_note), title_embed_model="test"
    )
    output = LLMOutput(paper_id=paper.id, kind=MCP_OUTPUT_KIND, content="x", model="mcp", prompt_version=0)
    library.add_all([other_ref, output])
    await library.flush()
    await library.execute(
        paper_references.insert(), [{"paper_id": paper.id, "ref_id": other_ref.id, "direction": "cites", "position": 1}]
    )
    await add_note(library, paper, "written by an agent", TITLE, kind="nugget", provenance="llm", source_id=output.id)
    await add_note(library, paper, "the reader's nugget", reader_note, kind="nugget")

    rows = (await reference_listing.listing(library, paper.id, "cites")).rows

    assert [r.title for r in rows] == ["Near the reader's note", "Under the MCP note"]
    assert rows[0].touches is not None and rows[0].touches.text == "the reader's nugget"
    assert rows[1].touches is None


async def test_a_kept_llm_note_still_counts(library):
    paper, _ = await setup_reference(library)
    draft = LLMOutput(paper_id=paper.id, kind="nuggets_draft", content="x", model="fake", prompt_version=1)
    library.add(draft)
    await library.flush()
    await add_note(library, paper, "kept from a draft", at(0.9), kind="nugget", provenance="llm", source_id=draft.id)

    assert (await only_row(library, paper)).touches.text == "kept from a draft"


async def test_the_references_page_carries_the_touch_too(library):
    paper, ref = await setup_reference(library)
    await library.execute(
        ExternalRef.__table__.update().where(ExternalRef.id == ref.id).values(queued_at=datetime.now(timezone.utc))
    )
    await add_note(library, paper, "a nugget on the page", at(0.9), kind="nugget")

    page = await reference_listing.library_listing(library)

    assert [r.touches.text for r in page.to_read if r.id == ref.id] == ["a nugget on the page"]


async def test_every_reference_stays_one_row_with_no_notes_no_vector_or_several_notes(library):
    paper, touched = await setup_reference(library, "Touched")
    bare = ExternalRef(title="No vector", title_embed_model="test")  # a model name but no vector
    library.add(bare)
    await library.flush()
    await library.execute(
        paper_references.insert(), [{"paper_id": paper.id, "ref_id": bare.id, "direction": "cites", "position": 1}]
    )
    await add_note(library, paper, "the closest nugget", at(0.9), kind="nugget")
    await add_note(library, paper, "a further nugget", at(0.7), kind="nugget")

    rows = (await reference_listing.listing(library, paper.id, "cites")).rows

    assert [(r.title, r.touches is not None) for r in rows] == [("Touched", True), ("No vector", False)]
