import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

LinkKindName = Literal["agrees", "extends", "contradicts"]


class LinkCandidateOut(BaseModel):
    id: uuid.UUID
    title: str
    year: int | None
    linked: bool  # already linked to this paper (in the Graph)


class LinkLineOut(BaseModel):
    index: int
    kind: LinkKindName
    text: str
    a_quote: str  # this paper's
    b_quote: str  # the other paper's
    state: Literal["offered", "kept", "dropped"]
    link_id: uuid.UUID | None  # the link a kept line became


class LinksDraftOut(BaseModel):
    output_id: uuid.UUID
    created_at: datetime
    other_id: uuid.UUID
    other_title: str | None  # null once the other paper is deleted
    lines: list[LinkLineOut]


class TypedLinkOut(BaseModel):
    link_id: uuid.UUID
    kind: LinkKindName
    label: str
    provenance: Literal["human", "llm", "llm_edited"]
    other_id: uuid.UUID
    other_title: str
    this_quote: str | None  # from this paper
    other_quote: str | None  # from the other paper
