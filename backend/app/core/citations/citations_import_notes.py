"""The notes an import of citations writes on a paper, and the discard of a paper it just made (M42.1: the notes are
recorded by core/history). Moved out of citations_import_apply.py, which is at the size cap."""

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.citations.citations_import import ImportEntry
from app.core.history import note_changes
from app.core.notes import notes
from app.core.papers import papers
from app.models import Note, Provenance, note_papers

FROM_ZOTERO = "From Zotero — "
# The notes API's own body limit (schemas/notes.py, NoteCreate/NoteUpdate max_length; no shared constant there).
NOTE_MAX_CHARS = 50_000
NOTE_CUT = "… (cut at 50,000 characters)"


async def _add_note(session: AsyncSession, paper_id: uuid.UUID, body: str) -> uuid.UUID:
    """An unanchored note by You on the paper, as notes_markdown.import_files makes one. Returns its id."""
    note = Note(body=body, provenance=Provenance.HUMAN)
    session.add(note)
    await session.flush()
    await notes._link(session, note.id, [paper_id])
    return note.id


def _capped(body: str | None) -> str | None:
    """A note longer than the notes API takes is cut (and says so), so it can still be read and edited in the app."""
    return body[: NOTE_MAX_CHARS - len(NOTE_CUT)] + NOTE_CUT if body and len(body) > NOTE_MAX_CHARS else body


def _zotero_note(entry: ImportEntry, note_tags: list[str]) -> str | None:
    parts = [f"tags: {', '.join(note_tags)}" if note_tags else None,
             f"collection: {entry.collection}" if entry.collection else None]  # fmt: skip
    return FROM_ZOTERO + "; ".join(p for p in parts if p) if any(parts) else None


async def _discard(session: AsyncSession, paper_id: uuid.UUID) -> None:
    """A paper this import just created, with the notes linked to it (all this import's)."""
    await session.rollback()
    linked = select(note_papers.c.note_id).where(note_papers.c.paper_id == paper_id)
    await note_changes.deleted(session, list(await session.scalars(linked)))
    await session.execute(delete(Note).where(Note.id.in_(linked)))
    await papers.delete_paper(session, paper_id)
