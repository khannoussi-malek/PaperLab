"""Writing a package's notes and their highlights into a library (M42.1: each written note is recorded by core/history).
Moved out of package_import.py, which is at the size cap."""

import uuid
from datetime import datetime, timezone

from sqlalchemy.dialects.postgresql import insert

from app.core.history import note_changes
from app.core.notes import ai_notes, notes
from app.core.papers import papers
from app.models import Note, note_anchors


async def _chunk_for(session, paper_id: uuid.UUID, page: int, quoted: str) -> uuid.UUID | None:
    """The chunk on this page that holds the quote, when the paper has its text here; else None (the column is kept
    for a later locate, never guessed)."""
    needle = notes.fold(quoted or "")
    if not needle:
        return None
    for chunk in await papers.list_chunks(session, paper_id, page):
        if ai_notes.quote_hits(chunk.text, needle):
            return chunk.id
    return None


def _moment(value: str | None, default: datetime) -> datetime:
    """An exported timestamp as the notes table keeps it: naive, in UTC (its columns have no time zone)."""
    if not value:
        return default
    moment = datetime.fromisoformat(value)
    return moment.astimezone(timezone.utc).replace(tzinfo=None) if moment.tzinfo else moment


async def _notes_into(session, rows: list[dict], ids: dict) -> int:
    made: list[uuid.UUID] = []
    for row in rows:
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        note = Note(
            body=row["body"], provenance=row["provenance"], kind=row.get("kind"),
            color=notes.normalize_color(row.get("color") or notes.DEFAULT_COLOR),
            created_at=_moment(row.get("created_at"), now), updated_at=_moment(row.get("updated_at"), now),
        )  # fmt: skip
        session.add(note)
        await session.flush()
        made.append(note.id)
        await notes._link(session, note.id, [ids[k] for k in row.get("papers") or []])
        for hl in row.get("highlights") or []:
            paper_id = ids[hl["paper"]]
            await session.execute(
                insert(note_anchors)
                .values(
                    note_id=note.id,
                    paper_id=paper_id,
                    page=hl["page"],
                    bbox=[list(map(float, r)) for r in hl["rects"]],
                    quoted_text=hl.get("quoted_text") or "",
                    chunk_id=await _chunk_for(session, paper_id, hl["page"], hl.get("quoted_text") or ""),
                )
                .on_conflict_do_nothing()
            )
    await note_changes.created(session, made, source="package")
    return len(rows)
