import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.checks import CheckRequest


class SectionReadsOut(BaseModel):
    chunk_ids: list[uuid.UUID]  # the sections the reader ticked, by their first chunk


class QuizAnswerRequest(CheckRequest):
    answer: str | None = None  # the reader's own words
    retry: bool = False  # check the stored answer again (no answer in the body)


class _FromService(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class QuizLineOut(_FromService):
    verdict: Literal["got", "missed", "wrong"]
    text: str  # the model's own words, label and quote removed
    quote: str | None  # the paper's sentence, verbatim; null for a Wrong line that says the section never does
    chunk_id: uuid.UUID | None
    page: int | None


class QuizCheckOut(_FromService):
    lines: list[QuizLineOut]
    dropped: int  # lines of the reply that broke the rules and were left out
    model: str
    created_at: datetime


class QuizRoundOut(_FromService):
    id: uuid.UUID
    step: Literal["problem", "why_hard", "key_idea", "evidence", "assumed"]
    question: str
    answer: str | None
    answered_at: datetime | None
    check: QuizCheckOut | None
    saved: bool  # in a Q&A note
    skipped: bool
    cut: bool  # the section was cut to the quiz budget: its first part only


class QuizSectionOut(_FromService):
    chunk_id: uuid.UUID
    rounds: list[QuizRoundOut]


class QuizOut(_FromService):
    sections: list[QuizSectionOut]
