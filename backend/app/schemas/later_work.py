import uuid

from pydantic import BaseModel, ConfigDict


class LaterWorkRefOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    year: int | None
    doi: str | None
    external_ids: dict[str, str]


class LaterWorkOut(BaseModel):
    """One of the reader's open problems on a paper, with the later works citing the paper that come close (M88)."""

    model_config = ConfigDict(from_attributes=True)

    note_id: uuid.UUID
    text: str
    works: list[LaterWorkRefOut]
