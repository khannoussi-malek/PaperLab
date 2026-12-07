"""POST /api/papers/{id}/quiz/sections/{chunk}/rounds (SSE): asking a question about a ticked section (M80 §4)."""
# ruff: noqa: F811 (pytest fixtures are imported, then named as parameters)

import uuid
from datetime import datetime, timedelta

import pytest
from conftest import parse_sse
from sqlalchemy import select
from test_briefs_api import HEADINGS
from test_sections import paper_with_headings

from app.api.deps import resolve_check_llm
from app.core.notes import quiz
from app.core.papers import section_reads
from app.models import LLMOutput, QuizRound

pytestmark = pytest.mark.anyio

BASE = datetime(2020, 1, 1)  # naive, like the timestamp columns; far before now() so the new round is the newest
METHOD, INTRO = 2, 1  # chunk indices of "2 Method" and "1 Introduction" in HEADINGS


class ScriptedLLM:
    """A model whose reply is the given tokens, whatever it is asked."""

    model, connection_name, host = "scripted", "Scripted", "scripted"

    def __init__(self, *tokens: str):
        self.tokens = tokens

    async def stream(self, system, prompt):
        for token in self.tokens:
            yield token


def ask(client, paper_id, chunk_id):
    return client.post(f"/api/papers/{paper_id}/quiz/sections/{chunk_id}/rounds", json={})


async def seed_round(session, paper, chunk, n, answer="An answer.", step="key_idea"):
    """An earlier round with question 'Question {n}?', made at BASE + n minutes so the order is set."""
    question = LLMOutput(
        paper_id=paper.id, kind="quiz_question", question=f"Question {n}?", content=f"Question: Question {n}?",
        model="fake", prompt_version=1,
    )  # fmt: skip
    session.add(question)
    await session.flush()
    session.add(
        QuizRound(
            paper_id=paper.id,
            section_chunk_id=chunk.id,
            step=step,
            question_id=question.id,
            answer=answer,
            answered_at=BASE if answer else None,
            created_at=BASE + timedelta(minutes=n),
        )
    )
    await session.commit()


async def rounds(session, paper):
    return list(await session.scalars(select(QuizRound).where(QuizRound.paper_id == paper.id)))


async def test_asking_on_an_unticked_section_is_refused(client, session, fake_llm):
    paper, chunks = await paper_with_headings(session, HEADINGS)

    response = await ask(client, paper.id, chunks[METHOD].id)

    assert (response.status_code, response.json()["detail"]) == (409, "section_not_read")
    assert await rounds(session, paper) == []


async def test_asking_saves_a_round_with_its_step(client, session, fake_llm):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    await section_reads.set_read(session, paper.id, chunks[METHOD].id, True)

    response = await ask(client, paper.id, chunks[METHOD].id)

    assert response.status_code == 200
    assert parse_sse(response.text)[-1][0] == "done"
    [round_] = await rounds(session, paper)
    assert round_.step == "key_idea"
    question = await session.get(LLMOutput, round_.question_id)
    assert (question.kind, question.question) == ("quiz_question", "What problem does this section address?")
    assert fake_llm.calls[0][0] == quiz.QUESTION_SYSTEM


async def test_a_rejected_question_saves_nothing(client, session, app):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    await section_reads.set_read(session, paper.id, chunks[METHOD].id, True)
    app.dependency_overrides[resolve_check_llm] = lambda: ScriptedLLM("Not a question")

    events = parse_sse((await ask(client, paper.id, chunks[METHOD].id)).text)

    assert [name for name, _ in events] == ["sources", "error"]
    assert events[-1][1]["message"] == "question_rejected"
    assert await rounds(session, paper) == []
    assert (await session.scalars(select(LLMOutput).where(LLMOutput.paper_id == paper.id))).all() == []


async def test_a_question_copying_eight_words_is_rejected(client, session, app):
    paper, chunks = await paper_with_headings(
        session,
        HEADINGS,
        texts=[
            "Abstract text.",
            "Intro text.",
            "Readers note that the method uses a gated memory bank for recall here.",
            "Conclusion.",
        ],
    )
    await section_reads.set_read(session, paper.id, chunks[METHOD].id, True)
    app.dependency_overrides[resolve_check_llm] = lambda: ScriptedLLM(
        "Question: Readers note that the method uses a gated memory bank for recall here?"
    )

    events = parse_sse((await ask(client, paper.id, chunks[METHOD].id)).text)

    assert events[-1][1]["message"] == "question_rejected"
    assert await rounds(session, paper) == []


async def test_asking_errors(client, session, fake_llm):
    back, back_chunks = await paper_with_headings(session, ["Abstract", "References"])
    nonstart, nonstart_chunks = await paper_with_headings(session, ["Abstract", "2 Method", "2 Method"])
    nopdf, nopdf_chunks = await paper_with_headings(session, HEADINGS, has_pdf=False)

    cases = [
        (back.id, back_chunks[1].id, 422, "back_matter"),
        (nonstart.id, nonstart_chunks[2].id, 422, "not_a_section_start"),
        (nopdf.id, nopdf_chunks[METHOD].id, 409, "needs_full_text"),
        (uuid.uuid4(), uuid.uuid4(), 404, None),
    ]
    for paper_id, chunk_id, status, detail in cases:
        response = await ask(client, paper_id, chunk_id)
        assert response.status_code == status
        if detail:
            assert response.json()["detail"] == detail


async def test_the_prompt_carries_the_last_four_answered_rounds(client, session, fake_llm):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    await section_reads.set_read(session, paper.id, chunks[METHOD].id, True)
    for n in range(5):
        await seed_round(session, paper, chunks[METHOD], n)

    await ask(client, paper.id, chunks[METHOD].id)

    prompt = fake_llm.calls[0][1]
    assert "Question 0?" not in prompt
    shown = [f"Question {n}?" for n in range(1, 5)]
    assert all(text in prompt for text in shown)
    assert [prompt.index(text) for text in shown] == sorted(prompt.index(text) for text in shown)


async def test_skipped_rounds_do_not_move_the_ladder(client, session, fake_llm):
    paper, chunks = await paper_with_headings(session, HEADINGS)
    await section_reads.set_read(session, paper.id, chunks[METHOD].id, True)
    await seed_round(session, paper, chunks[METHOD], 0, answer=None)  # skipped
    await seed_round(session, paper, chunks[METHOD], 1, answer="Got it.")  # answered: one step deeper

    await ask(client, paper.id, chunks[METHOD].id)

    newest = max(await rounds(session, paper), key=lambda r: r.created_at)
    assert newest.step == "evidence"


async def test_a_long_section_is_cut_and_flagged(client, session, fake_llm):
    paper, chunks = await paper_with_headings(
        session, ["Abstract", "2 Method", "2 Method"], texts=["Short.", "a" * 20_000, "b" * 20_000]
    )
    await section_reads.set_read(session, paper.id, chunks[1].id, True)

    await ask(client, paper.id, chunks[1].id)

    [round_] = await rounds(session, paper)
    assert round_.cut is True
