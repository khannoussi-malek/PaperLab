# ruff: noqa: F811 (library, a fixture from test_reference_page, is taken as an argument)
"""The References page's outside picks: works below its cut, well cited and far from the reader's notes, or picked
at random, as a spot-check against an echo chamber (M84 §1)."""

from datetime import datetime, timezone

import pytest
from conftest import toward, unit_vector
from sqlalchemy import text
from test_reference_page import add_papers, add_ref, library, link  # noqa: F401

from app.core.citations import reference_listing
from app.core.notes.ai_notes import MCP_OUTPUT_KIND
from app.models import LLMOutput, Note, NoteEmbedding

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

NOTE = unit_vector("the reader's note")
SEED = "2026-12-10:library"


async def reader_note(session, vector=NOTE, provenance="human", source_id=None) -> None:
    note = Note(body="a note", provenance=provenance, source_id=source_id)
    session.add(note)
    await session.flush()
    noted_at = datetime.now(timezone.utc)
    session.add(NoteEmbedding(note_id=note.id, embedding=vector, embed_model="test", noted_at=noted_at))
    await session.flush()


async def cited_once(session, paper, title, cites, similarity=None):
    """A reference only `paper` cites, so it misses the page's cut."""
    vector = {} if similarity is None else {"title_embedding": toward(NOTE, similarity), "title_embed_model": "test"}
    ref = await add_ref(session, title, cited_by_count=cites, **vector)
    await link(session, ref, paper)
    return ref


async def pool(session):
    """Two library papers; a work both cite (on the page), a queued one (To read), and seven cited by one only."""
    first, second = await add_papers(session, "First", "Second")
    await link(session, await add_ref(session, "Cited by both", cited_by_count=5000), first, second)
    queued = await cited_once(session, first, "Queued", 4000, 0.0)
    await session.execute(text("UPDATE external_refs SET queued_at = now() WHERE id = :id"), {"id": queued.id})
    await cited_once(session, first, "Near and famous", 1000, 0.9)
    await cited_once(session, first, "Far and famous", 900, 0.1)
    await cited_once(session, first, "Middling", 800, 0.3)
    for i in range(4):
        await cited_once(session, first, f"Obscure {i}", i + 1, 0.5)
    return first


async def outside(session, seed=SEED):
    return (await reference_listing.library_listing(session, seed=seed)).outside


async def test_two_well_cited_works_far_from_the_notes_and_one_at_random(library):
    await pool(library)
    await reader_note(library)

    picks = await outside(library)

    assert [(p.reference.title, p.why) for p in picks[:2]] == [("Far and famous", "far"), ("Middling", "far")]
    assert picks[2].why == "random"
    assert picks[2].reference.title in {"Near and famous"} | {f"Obscure {i}" for i in range(4)}


async def test_the_random_pick_holds_for_a_seed_and_moves_across_seeds(library):
    first = await pool(library)
    for i in range(4, 10):  # a random pool of 11: "Near and famous" and Obscure 0-9
        await cited_once(library, first, f"Obscure {i}", 1, 0.5)
    await reader_note(library)

    assert (await outside(library))[2].reference.id == (await outside(library))[2].reference.id
    assert len({(await outside(library, f"day {d}"))[2].reference.title for d in range(10)}) > 1


async def test_the_picks_repeat_neither_each_other_nor_the_pages_lists(library):
    await pool(library)
    await reader_note(library)

    page = await reference_listing.library_listing(library, seed=SEED)

    listed = {r.id for r in page.to_read + page.cited_by_several + page.citing_several}
    picked = {p.reference.id for p in page.outside}
    assert len(picked) == 3 and not picked & listed


async def test_an_mcp_written_note_does_not_make_a_work_close(library):
    await pool(library)
    # No paper: the shadowed papers table is invisible to llm_outputs' foreign key.
    agent = LLMOutput(paper_id=None, kind=MCP_OUTPUT_KIND, content="x", model="mcp", prompt_version=0)
    library.add(agent)
    await library.flush()
    await reader_note(library)
    # The agent's note sits right on "Far and famous": counted, it would make that work the closest of all.
    await reader_note(library, toward(NOTE, 0.1), provenance="llm", source_id=agent.id)  # "Far and famous"'s vector

    assert [p.reference.title for p in (await outside(library))[:2]] == ["Far and famous", "Middling"]


async def test_with_no_vectors_the_most_cited_stand_in_for_far(library):
    first, second = await add_papers(library, "First", "Second")
    for title, cites in [("Most cited", 300), ("Second most", 200), ("Third", 100), ("Unknown count", None)]:
        await cited_once(library, first, title, cites)

    picks = await outside(library)

    assert [(p.reference.title, p.why) for p in picks[:2]] == [("Most cited", "far"), ("Second most", "far")]
    assert picks[2].reference.title in {"Third", "Unknown count"}


async def test_nothing_below_the_cut_gives_no_picks(library):
    first, second = await add_papers(library, "First", "Second")
    await link(library, await add_ref(library, "Cited by both", cited_by_count=10), first, second)

    assert await outside(library) == []


async def test_the_page_api_carries_the_picks(client, library):
    await pool(library)
    await reader_note(library)

    body = (await client.get("/api/references")).json()

    assert [(p["reference"]["title"], p["why"]) for p in body["outside"][:2]] == [
        ("Far and famous", "far"),
        ("Middling", "far"),
    ]
    assert len(body["outside"]) == 3
