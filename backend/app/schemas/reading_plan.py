import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

Kind = Literal["background", "question"]
Provenance = Literal["human", "llm", "llm_edited"]
State = Literal["suggested", "kept"]
Mark = Literal["known", "look_up", "skip"]


class PlanRef(BaseModel):
    id: uuid.UUID
    title: str
    year: int | None
    first_author: str | None
    library_paper_id: uuid.UUID | None  # the library copy, once the reference was imported


class PlanItemOut(BaseModel):
    id: uuid.UUID
    paper_id: uuid.UUID
    kind: Kind
    text: str
    provenance: Provenance
    state: State
    mark: Mark | None
    done: bool
    ref: PlanRef | None  # null for questions, for "(no source)" lines and for a deleted reference
    created_at: datetime


class PlanOut(BaseModel):
    items: list[PlanItemOut]
    has_references: bool  # the paper has a stored cited reference: pointers are possible


class QuestionIn(BaseModel):
    text: str


class PlanPatch(BaseModel):
    mark: Mark | None = None  # background lines only
    state: Literal["kept"] | None = None  # keeps a suggested question
    text: str | None = None  # the item's wording, checked like the item's kind
    done: bool | None = None
