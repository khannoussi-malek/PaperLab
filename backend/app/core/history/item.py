"""One line of a paper's or a search result's history (M42.1 Task 8). Plain data: the route turns it into JSON."""

from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class Item:
    id: str  # the entry's number for the history; "before-<kind>-<row id>" for what came before history was kept
    at: datetime | None  # None for "before history was kept"
    who: str | None  # the person's name
    is_me: bool
    made_by: str  # person | claude | automatic
    accepted_ai: str | None
    kind: str
    workspace: str | None
    status: str | None
    reason: str | None
    note: str | None
    text: str | None  # a note's words; None once erased
    source: str | None
    before_history: bool
