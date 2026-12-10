"""Someone may have worked on this (M88): later works citing a paper whose titles come close to the reader's open
problems on it."""

import uuid
from datetime import datetime, timezone

import pytest
from conftest import toward, unit_vector
from sqlalchemy import delete

from app.core.notes import later_work
from app.core.notes.ai_notes import MCP_OUTPUT_KIND
from app.domain.errors import NotFound
from app.models import ExternalRef, LLMOutput, Note, NoteEmbedding, Paper, note_papers, paper_references

pytestmark = pytest.mark.anyio

PROBLEM = unit_vector("an open problem")


@pytest.fixture
async def library(session):
    for model in (NoteEmbedding, Note):
        await session.execute(delete(model))
    return session


async def add_paper(session, title="The paper") -> Paper:
    paper = Paper(file_path="/nonexistent.pdf", title=title)
    session.add(paper)
    await session.flush()
    return paper


async def problem(
    session, on, body, vector=PROBLEM, kind="future_work", provenance="human", source_id=None, model="test"
):
    note = Note(body=body, provenance=provenance, kind=kind, source_id=source_id)
    session.add(note)
    await session.flush()
    await session.execute(note_papers.insert(), [{"note_id": note.id, "paper_id": on.id}])
    noted_at = datetime.now(timezone.utc)
    session.add(NoteEmbedding(note_id=note.id, embedding=vector, embed_model=model, noted_at=noted_at))
    await session.flush()
    return note


async def citing(session, paper, title, similarity, direction="cited_by", model="test", base=PROBLEM, **fields):
    ref = ExternalRef(title=title, title_embedding=toward(base, similarity), title_embed_model=model, **fields)
    session.add(ref)
    await session.flush()
    await session.execute(
        paper_references.insert(), [{"paper_id": paper.id, "ref_id": ref.id, "direction": direction, "position": 0}]
    )
    return ref


def titles(found) -> list[tuple[str, list[str]]]:
    return [(item.text, [work.title for work in item.works]) for item in found]


async def test_a_citing_work_close_to_an_open_problem_is_named_with_its_links(library):
    paper = await add_paper(library)
    note = await problem(library, paper, "Does the gated memory hold up on documents longer than a book chapter")
    work = await citing(library, paper, "Gated memory on book-length text", 0.9, year=2027, doi="10.5555/later",
                        external_ids={"semantic_scholar": "abc"})  # fmt: skip
    await citing(library, paper, "Something unrelated", 0.2)

    [found] = await later_work.later_work(library, paper.id)

    assert (found.note_id, found.text) == (note.id, "Does the gated memory hold up on documents longer than…")
    assert found.works == [
        later_work.LaterWorkRef(
            work.id, "Gated memory on book-length text", 2027, "10.5555/later", {"semantic_scholar": "abc"}
        )
    ]


async def test_only_this_papers_citing_works_count(library):
    paper, other = await add_paper(library), await add_paper(library, "Other")
    await problem(library, paper, "an open problem")
    await citing(library, paper, "A work this paper cites", 0.95, direction="cites")
    await citing(library, other, "A work citing another paper", 0.95)

    assert await later_work.later_work(library, paper.id) == []


async def test_only_the_readers_open_problems_on_this_paper_count(library):
    paper, other = await add_paper(library), await add_paper(library, "Other")
    await citing(library, paper, "A close citing work", 0.95)
    await problem(library, paper, "a nugget, not an open problem", kind="nugget")
    await problem(library, other, "an open problem on another paper")
    mcp = LLMOutput(kind=MCP_OUTPUT_KIND, content="", model="agent", prompt_version=1)
    library.add(mcp)
    await library.flush()
    await problem(library, paper, "an agent's open problem", provenance="llm", source_id=mcp.id)
    await problem(library, paper, "embedded by another model", model="other")

    assert await later_work.later_work(library, paper.id) == []


async def test_each_problem_names_its_closest_works_and_the_list_stops_at_its_caps(library):
    paper = await add_paper(library)
    for i in range(later_work.MAX_PROBLEMS + 1):
        await problem(library, paper, f"problem {i}")
    for i, similarity in enumerate([0.95, 0.9, 0.85]):
        await citing(library, paper, f"work {i}", similarity)

    found = await later_work.later_work(library, paper.id)

    assert len(found) == later_work.MAX_PROBLEMS
    assert all([w.title for w in item.works] == ["work 0", "work 1"] for item in found)


async def test_an_unknown_paper_is_not_found(library):
    with pytest.raises(NotFound):
        await later_work.later_work(library, uuid.uuid4())


async def test_the_api_answers_each_problem_with_its_works(client, library):
    paper = await add_paper(library)
    note = await problem(library, paper, "an open problem")
    work = await citing(library, paper, "A close citing work", 0.9, year=2027)

    body = (await client.get(f"/api/papers/{paper.id}/later-work")).json()

    assert body == [{
        "note_id": str(note.id), "text": "an open problem",
        "works": [{"id": str(work.id), "title": "A close citing work", "year": 2027, "doi": None, "external_ids": {}}],
    }]  # fmt: skip


async def test_problems_rank_by_their_closest_work_and_the_farthest_is_cut(library):
    paper = await add_paper(library)
    similarities = [0.76, 0.95, 0.78, 0.9, 0.8, 0.85]  # added in this order, so neither insertion nor id order ranks
    for i, similarity in enumerate(similarities):
        vector = unit_vector(f"problem {i}")
        await problem(library, paper, f"problem {i}", vector=vector)
        await citing(library, paper, f"work {i}", similarity, base=vector)

    found = await later_work.later_work(library, paper.id)

    assert titles(found) == [(f"problem {i}", [f"work {i}"]) for i in (1, 3, 5, 4, 2)]


async def test_a_citing_work_embedded_by_another_model_never_matches(library):
    paper = await add_paper(library)
    await problem(library, paper, "an open problem")
    await citing(library, paper, "Embedded by another model", 0.95, model="other")

    assert await later_work.later_work(library, paper.id) == []
