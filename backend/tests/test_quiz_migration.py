"""The quiz tables (section_reads, quiz_rounds) and the qa note kind (M80, migration 0084)."""

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from test_sections import paper_with_headings

from app.models import LLMOutput, Note, QuizRound, SectionRead

pytestmark = pytest.mark.anyio


async def test_quiz_round_round_trips(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    question = LLMOutput(
        paper_id=paper.id, kind="quiz_question", content="Question: Why?", model="fake", prompt_version=1
    )
    session.add(question)
    await session.flush()
    round_ = QuizRound(paper_id=paper.id, section_chunk_id=chunks[1].id, step="problem", question_id=question.id)
    session.add(round_)
    await session.flush()

    await session.refresh(round_)
    assert round_.cut is False
    assert round_.answer is None


async def test_section_read_cascades_with_its_chunk(session):
    paper, chunks = await paper_with_headings(session, ["Abstract", "1 Introduction"])
    session.add(SectionRead(paper_id=paper.id, chunk_id=chunks[1].id))
    await session.flush()

    await session.delete(chunks[1])
    await session.flush()

    remaining = (await session.execute(select(SectionRead))).scalars().all()
    assert remaining == []


async def test_a_qa_note_is_allowed(session):
    session.add(Note(body="x", provenance="human", kind="qa"))
    await session.flush()

    session.add(Note(body="x", provenance="human", kind="nonsense"))
    with pytest.raises(IntegrityError):
        await session.flush()
