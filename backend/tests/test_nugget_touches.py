"""First pass names the reader's nuggets from other papers that this paper comes close to (M84 §2)."""

import uuid
from datetime import datetime, timezone

import pytest
from conftest import toward, unit_vector
from sqlalchemy import delete

from app.core.notes import nugget_touch
from app.core.notes.ai_notes import MCP_OUTPUT_KIND
from app.domain.errors import NotFound
from app.models import Chunk, LLMOutput, Note, NoteEmbedding, Paper, note_papers

pytestmark = pytest.mark.anyio

EARLY, LATE = unit_vector("an early passage"), unit_vector("a late passage")


@pytest.fixture
async def library(session):
    for model in (NoteEmbedding, Note):
        await session.execute(delete(model))
    return session


async def paper_with_chunks(session, title="The new paper") -> Paper:
    """A paper whose page-2 chunk embeds to EARLY and page-7 chunk to LATE."""
    paper = Paper(file_path="/nonexistent.pdf", title=title)
    session.add(paper)
    await session.flush()
    for ordinal, (page, vector) in enumerate([(2, EARLY), (7, LATE)]):
        session.add(
            Chunk(
                paper_id=paper.id, ordinal=ordinal, page=page, bbox=[[1, 2, 3, 4]], text=f"chunk {ordinal}",
                embedding=vector, embed_model="test", strategy_ver=1,
            )
        )  # fmt: skip
    await session.flush()
    return paper


async def nugget(session, on: Paper, body, vector, kind="nugget", provenance="human", source_id=None, model="test"):
    note = Note(body=body, provenance=provenance, kind=kind, source_id=source_id)
    session.add(note)
    await session.flush()
    await session.execute(note_papers.insert(), [{"note_id": note.id, "paper_id": on.id}])
    noted_at = datetime.now(timezone.utc)
    session.add(NoteEmbedding(note_id=note.id, embedding=vector, embed_model=model, noted_at=noted_at))
    await session.flush()
    return note


async def test_a_nugget_from_another_paper_touches_this_one_at_its_closest_page(library):
    paper = await paper_with_chunks(library)
    other = await paper_with_chunks(library, "An earlier paper")
    body = "Retrieval quality matters more than model size for answering questions over long papers"
    kept = await nugget(library, other, body, toward(LATE, 0.9))

    touches = await nugget_touch.nugget_touches(library, paper.id)

    assert touches == [
        nugget_touch.PaperTouch(
            note_id=kept.id,
            paper_id=other.id,
            text="Retrieval quality matters more than model size for answering questions…",
            page=7,
        )
    ]


async def test_this_papers_own_nuggets_never_touch_it(library):
    paper = await paper_with_chunks(library)
    await nugget(library, paper, "a nugget kept on this very paper", toward(EARLY, 0.95))

    assert await nugget_touch.nugget_touches(library, paper.id) == []


async def test_a_nugget_on_this_paper_and_another_still_never_touches_this_one(library):
    paper = await paper_with_chunks(library)
    other = await paper_with_chunks(library, "An earlier paper")
    both = await nugget(library, other, "a nugget on both papers", toward(EARLY, 0.95))
    await library.execute(note_papers.insert(), [{"note_id": both.id, "paper_id": paper.id}])

    assert await nugget_touch.nugget_touches(library, paper.id) == []


async def test_a_paper_with_no_chunks_has_no_touches(library):
    paper = Paper(file_path=None, title="Metadata only")
    library.add(paper)
    other = await paper_with_chunks(library, "An earlier paper")
    await nugget(library, other, "a nugget", toward(EARLY, 0.95))

    assert await nugget_touch.nugget_touches(library, paper.id) == []


async def test_only_close_reader_nuggets_under_the_same_model_touch(library):
    paper = await paper_with_chunks(library)
    other = await paper_with_chunks(library, "An earlier paper")
    agent = LLMOutput(paper_id=other.id, kind=MCP_OUTPUT_KIND, content="x", model="mcp", prompt_version=0)
    library.add(agent)
    await library.flush()
    await nugget(library, other, "written over MCP", toward(EARLY, 0.95), provenance="llm", source_id=agent.id)
    await nugget(library, other, "an ordinary note", toward(EARLY, 0.95), kind=None)
    await nugget(library, other, "a distant nugget", toward(EARLY, nugget_touch.NUGGET_TOUCH - 0.1))
    await nugget(library, other, "another model's nugget", toward(EARLY, 0.95), model="other")

    assert await nugget_touch.nugget_touches(library, paper.id) == []


async def test_a_nugget_at_0_7_is_only_loosely_related_and_does_not_touch(library):
    # On live data, 0.70 to 0.75 was where unrelated notes began to pass ("test" against a paper on testing humor).
    paper = await paper_with_chunks(library)
    other = await paper_with_chunks(library, "An earlier paper")
    await nugget(library, other, "a loosely related nugget", toward(EARLY, 0.7))

    assert await nugget_touch.nugget_touches(library, paper.id) == []


async def test_at_most_three_touches_best_first(library):
    paper = await paper_with_chunks(library)
    other = await paper_with_chunks(library, "An earlier paper")
    for similarity in (0.8, 0.95, 0.85, 0.77):
        await nugget(library, other, f"nugget at {similarity}", toward(EARLY, similarity))

    touches = await nugget_touch.nugget_touches(library, paper.id)

    assert [t.text for t in touches] == ["nugget at 0.95", "nugget at 0.85", "nugget at 0.8"]


async def test_an_unknown_paper_is_not_found(library):
    with pytest.raises(NotFound):
        await nugget_touch.nugget_touches(library, uuid.uuid4())


async def test_the_api_lists_the_touches(client, library):
    paper = await paper_with_chunks(library)
    other = await paper_with_chunks(library, "An earlier paper")
    kept = await nugget(library, other, "short nugget", toward(EARLY, 0.9))

    response = await client.get(f"/api/papers/{paper.id}/nugget-touches")

    assert response.status_code == 200
    assert response.json() == [{"note_id": str(kept.id), "paper_id": str(other.id), "text": "short nugget", "page": 2}]
    assert (await client.get(f"/api/papers/{uuid.uuid4()}/nugget-touches")).status_code == 404
