import uuid

from pydantic import BaseModel

from app.schemas.checks import CheckRequest


class SectionReadsOut(BaseModel):
    chunk_ids: list[uuid.UUID]  # the sections the reader ticked, by their first chunk


class QuizAnswerRequest(CheckRequest):
    answer: str | None = None  # the reader's own words
    retry: bool = False  # check the stored answer again (no answer in the body)
