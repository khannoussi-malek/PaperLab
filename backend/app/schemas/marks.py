import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict

Category = Literal["question", "claim", "evidence", "assumption"]
State = Literal["suggested", "kept", "dropped"]


class MarkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    category: Category
    quote: str  # the paper's sentence, verbatim
    page: int
    bbox: list[list[float]]  # rects on the page
    chunk_id: uuid.UUID
    section_chunk_id: uuid.UUID
    state: State
    recoloured: bool


class MarkSection(BaseModel):
    chunk_id: uuid.UUID  # the section's first chunk
    cut: bool  # the section was cut to the budget: its first part only


class MarksOut(BaseModel):
    marks: list[MarkOut]
    sections: list[MarkSection]


class MarkPatch(BaseModel):
    state: Literal["kept", "dropped"] | None = None
    category: Category | None = None  # recolouring keeps the mark too


class MarkProgressEvent(BaseModel):
    done: int
    total: int
    section_chunk_id: uuid.UUID
    cut: bool


class MarkDoneEvent(BaseModel):
    kept: int
    dropped: int
