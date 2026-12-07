"""The quiz listing and the Q&A note (M80 §6-§7): GET /api/papers/{id}/quiz and POST .../quiz/sections/{id}/note."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import pytest
from sqlalchemy import select
from test_briefs_api import HEADINGS
from test_quiz_api import METHOD, seed_round
from test_sections import paper_with_headings

from app.core.notes import notes, quiz_notes
from app.models import LLMOutput, QuizRound

pytestmark = pytest.mark.anyio


@pytest.fixture
async def paper_and_chunks(session):
    return await paper_with_headings(session, HEADINGS)


INTRO = 1
LINE_GOT = {"verdict": "got", "text": "you named it", "quote": "Text of chunk 2.", "passage": 0}
LINE_MISSED = {"verdict": "missed", "text": "why it matters", "quote": "Text of chunk 2.", "passage": 0}
BANNED = {"content", "raw", "reply", "check_result"}


def note_url(paper, chunk):
    return f"/api/papers/{paper.id}/quiz/sections/{chunk.id}/note"


async def seed_check(session, round_: QuizRound, lines, chunk, dropped=0):
    """A kept check on the round, as the answer's check saves it."""
    check = LLMOutput(
        paper_id=round_.paper_id,
        kind="quiz_check",
        content="raw reply",
        check_result={"lines": lines, "dropped": dropped},
        source_chunks=[chunk.id], parent_id=round_.question_id, model="fake", prompt_version=1,
    )  # fmt: skip
    session.add(check)
    await session.flush()
    round_.check_id = check.id
    await session.commit()


def keys(value) -> set[str]:
    """Every dict key anywhere in a JSON value."""
    if isinstance(value, dict):
        return set(value) | set().union(*(keys(v) for v in value.values()))
    if isinstance(value, list):
        return set().union(*(keys(v) for v in value), set())
    return set()


async def test_quiz_lists_rounds_in_section_order_with_skipped(session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    await seed_round(session, paper, chunks[METHOD], 0, answer=None)
    await seed_round(session, paper, chunks[METHOD], 1)
    await seed_round(session, paper, chunks[METHOD], 2, answer=None)  # the pending one: not skipped

    [section] = await quiz_notes.list_quiz(session, paper.id)

    assert section.chunk_id == chunks[METHOD].id
    assert [r.skipped for r in section.rounds] == [True, False, False]


async def test_quiz_lists_sections_in_reading_order(session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    await seed_round(session, paper, chunks[METHOD], 0)
    await seed_round(session, paper, chunks[INTRO], 1)

    found = await quiz_notes.list_quiz(session, paper.id)

    assert [s.chunk_id for s in found] == [chunks[INTRO].id, chunks[METHOD].id]


async def test_quiz_lists_rounds_whose_section_merged(session):
    """A round on a chunk that no longer starts a section (a re-ingest or a merge) is listed last, not an error."""
    paper, chunks = await paper_with_headings(session, ["Abstract", "2 Method", "2 Method", "3 Conclusion"])
    await seed_round(session, paper, chunks[2], 0)
    await seed_round(session, paper, chunks[3], 1)

    found = await quiz_notes.list_quiz(session, paper.id)

    assert [s.chunk_id for s in found] == [chunks[3].id, chunks[2].id]


async def test_save_section_note_body_and_anchor(session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    round_ = await seed_round(session, paper, chunks[METHOD], 0)
    await seed_check(session, round_, [LINE_GOT, LINE_MISSED], chunks[METHOD])

    note = await quiz_notes.save_section_note(session, paper.id, chunks[METHOD].id)

    assert (note.kind, note.provenance) == ("qa", "human")
    assert note.body == '**Q (key idea):** Question 0?\n**My answer:** An answer.\n> "Text of chunk 2." (p.3)'
    assert [a.page for a in note.anchors] == [chunks[METHOD].page]


async def test_saving_again_takes_only_new_rounds(session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    await seed_round(session, paper, chunks[METHOD], 0)
    await seed_round(session, paper, chunks[METHOD], 1)
    await quiz_notes.save_section_note(session, paper.id, chunks[METHOD].id)
    await seed_round(session, paper, chunks[METHOD], 2)

    second = await quiz_notes.save_section_note(session, paper.id, chunks[METHOD].id)

    assert "Question 2?" in second.body
    assert "Question 0?" not in second.body and "Question 1?" not in second.body


async def test_nothing_to_save(client, session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    await seed_round(session, paper, chunks[METHOD], 0)
    assert (await client.post(note_url(paper, chunks[METHOD]))).status_code == 201

    again = await client.post(note_url(paper, chunks[METHOD]))

    assert (again.status_code, again.json()["detail"]) == (409, "nothing_to_save")


async def test_deleting_the_note_frees_the_rounds(session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    round_ = await seed_round(session, paper, chunks[METHOD], 0)
    note = await quiz_notes.save_section_note(session, paper.id, chunks[METHOD].id)
    await notes.delete_note(session, note.id)
    await session.refresh(round_)
    assert round_.note_id is None

    again = await quiz_notes.save_section_note(session, paper.id, chunks[METHOD].id)

    assert "Question 0?" in again.body


async def test_quiz_out_has_no_raw_model_text(client, session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    round_ = await seed_round(session, paper, chunks[METHOD], 0)
    await seed_check(session, round_, [LINE_GOT, LINE_MISSED], chunks[METHOD], dropped=1)

    response = await client.get(f"/api/papers/{paper.id}/quiz")

    assert response.status_code == 200
    body = response.json()
    assert not BANNED & keys(body)
    [section] = body["sections"]
    [shown] = section["rounds"]
    assert set(shown) == {"id", "step", "question", "answer", "answered_at", "check", "saved", "skipped", "cut"}
    assert set(shown["check"]) == {"lines", "dropped", "model", "created_at"}
    assert set(shown["check"]["lines"][0]) == {"verdict", "text", "quote", "chunk_id", "page"}
    assert shown["check"]["dropped"] == 1 and shown["saved"] is False and shown["skipped"] is False


async def test_the_note_route_returns_a_qa_note(client, session, paper_and_chunks):
    paper, chunks = paper_and_chunks
    await seed_round(session, paper, chunks[METHOD], 0)

    response = await client.post(note_url(paper, chunks[METHOD]))

    assert response.status_code == 201
    assert (response.json()["kind"], response.json()["provenance"]) == ("qa", "human")
    [round_] = await session.scalars(select(QuizRound).where(QuizRound.paper_id == paper.id))
    assert round_.note_id is not None
