import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

CsName = Literal["category", "context", "correctness", "contributions"]


class DraftMarkOut(BaseModel):
    id: uuid.UUID
    k: int  # the [Mk] the reply cited


class DraftLineOut(BaseModel):
    c: CsName
    text: str
    marks: list[DraftMarkOut]


class DraftOut(BaseModel):
    output_id: uuid.UUID
    created_at: datetime
    n_marks: int  # the kept marks the draft was sent
    stale: bool  # a cited mark is gone or no longer kept
    lines: list[DraftLineOut]


class DraftNoteIn(BaseModel):
    keep: list[CsName] = Field(max_length=4)  # the lines the reader kept, in any order; none is 422 nothing_kept
