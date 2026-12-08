import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class ProblemCiteOut(BaseModel):
    tag: str  # N1 a kept nugget, M1 an assumption mark, R1 a rebuild-check line, L1 a contradicting link
    text: str  # what the draft was sent, so the line always shows what it rests on


class ProblemLineOut(BaseModel):
    index: int
    text: str
    cites: list[ProblemCiteOut]
    state: Literal["offered", "kept", "dropped"]
    note_id: uuid.UUID | None  # the future_work note a kept line became


class ProblemsDraftOut(BaseModel):
    output_id: uuid.UUID
    created_at: datetime
    lines: list[ProblemLineOut]
