"""One line of a paper's or a search result's history (M42.1 Task 8). Never holds a key, an ID or a signature."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class HistoryItemOut(BaseModel):
    id: str
    at: datetime | None  # null for "before history was kept"
    who: str | None  # the name; null when it is you and no name is set
    is_me: bool
    made_by: Literal["person", "claude", "automatic"]
    accepted_ai: str | None
    kind: Literal[
        "decision.first", "decision.full_text", "paper.added", "paper.removed", "note.created",
        "note.edited", "note.before", "note.deleted", "pdf.added",
    ]  # fmt: skip
    workspace: str | None
    status: str | None
    reason: str | None
    note: str | None
    text: str | None  # a note's words; null once erased
    source: str | None
    before_history: bool
