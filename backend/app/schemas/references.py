import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

Direction = Literal["cites", "cited_by"]
ReferencesState = Literal["none", "fetching", "ready", "failed"]


class NuggetTouchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    note_id: uuid.UUID
    paper_id: uuid.UUID
    text: str


class ReferenceOut(BaseModel):
    """A reference or citing work, ranked for this library. `cocitation` counts the library papers linked to it the
    same way; `paper_id` is set when the library holds it. Never a vector."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    authors: list[str]
    year: int | None
    venue: str | None
    doi: str | None
    arxiv_id: str | None
    openalex_id: str | None
    s2_id: str | None
    cited_by_count: int | None
    has_pdf: bool
    cocitation: int
    paper_id: uuid.UUID | None
    paper_has_pdf: bool | None  # null when the library doesn't hold it
    position: int
    queued_at: datetime | None
    touches: NuggetTouchOut | None = None  # the reader's nugget closest to it, when close enough


class ReferencesSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    cited_by_3plus: int
    with_pdf: int


class ReferencesOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    state: ReferencesState
    error: str | None
    direction: Direction
    summary: ReferencesSummary
    rows: list[ReferenceOut]


class RefreshOut(BaseModel):
    state: ReferencesState


class ImportReferenceIn(BaseModel):
    # Also file the new paper in this workspace (404 before any download when it's unknown).
    workspace_id: uuid.UUID | None = None


class QueueOut(BaseModel):
    """When the reference was marked To read; null once it's taken off."""

    queued_at: datetime | None


class UnfetchedPaperOut(BaseModel):
    id: uuid.UUID
    title: str
    state: str
    error: str | None


class CoverageOut(BaseModel):
    fetched: int
    total: int
    unfetched: list[UnfetchedPaperOut]


class OutsidePickOut(BaseModel):
    """A work from below the page's cut (M84): `far` is well cited but far from the reader's notes, `random` a
    seeded pick that changes daily."""

    model_config = ConfigDict(from_attributes=True)

    reference: ReferenceOut
    why: Literal["far", "random"]


class KeyAuthorOut(BaseModel):
    """An author the scope's bibliographies keep citing (M86), by Semantic Scholar author id."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    papers: int
    works: int


class KeyVenueOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    papers: int
    works: int


class ReferencePageOut(BaseModel):
    coverage: CoverageOut
    to_read: list[ReferenceOut]
    cited_by_several: list[ReferenceOut]
    citing_several: list[ReferenceOut]
    outside: list[OutsidePickOut]
    key_authors: list[KeyAuthorOut]
    key_venues: list[KeyVenueOut]
