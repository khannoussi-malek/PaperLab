import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class NuggetMarkOut(BaseModel):
    id: uuid.UUID
    k: int  # the [Mk] the reply cited
    quote: str
    page: int
    kept: bool  # false once the reader drops the mark: the line is then stale


class NuggetLineOut(BaseModel):
    index: int
    type: Literal["claim", "method", "idea"]
    text: str
    marks: list[NuggetMarkOut]
    state: Literal["offered", "kept", "dropped"]
    note_id: uuid.UUID | None  # the nugget note a kept line became


class NuggetDraftOut(BaseModel):
    output_id: uuid.UUID
    created_at: datetime
    n_marks: int  # the kept marks the draft was sent
    stale: bool  # a cited mark of an offered line is gone or no longer kept
    lines: list[NuggetLineOut]
