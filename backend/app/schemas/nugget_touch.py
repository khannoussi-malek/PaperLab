import uuid

from pydantic import BaseModel, ConfigDict


class PaperTouchOut(BaseModel):
    """One of the reader's nuggets from another paper that this paper comes close to: its first words, the nugget's
    paper (for the link to the note), and this paper's closest page."""

    model_config = ConfigDict(from_attributes=True)

    note_id: uuid.UUID
    paper_id: uuid.UUID
    text: str
    page: int
