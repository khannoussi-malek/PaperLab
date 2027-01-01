"""What the history records about notes (M42.1): a note created, edited or deleted, and its words before history was
kept. A note's words go beside its entry (`history_texts`), so deleting that row erases them; the entry keeps only
their salted hash. Papers and quotes are read here with their own selects: core/history never imports core/notes.

Changing only a note's papers or charts is not recorded.
"""

import json
import uuid
from collections.abc import Sequence

from sqlalchemy import cast, delete, func, select
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history.record import Change, record
from app.models import HistoryEntry, HistoryText, Note, note_anchors, note_papers


def _among(column, note_ids: Sequence[uuid.UUID]):
    """One array parameter: an import can name thousands of notes."""
    return column == func.any(cast(list(note_ids), ARRAY(UUID)))


async def _papers(session: AsyncSession, note_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
    papers: dict[uuid.UUID, list[str]] = {}
    for note_id, paper_id in await session.execute(
        select(note_papers.c.note_id, note_papers.c.paper_id).where(_among(note_papers.c.note_id, note_ids))
    ):
        papers.setdefault(note_id, []).append(str(paper_id))
    return papers


async def _changes(session: AsyncSession, kind: str, note_ids: Sequence[uuid.UUID], source: str | None = None):
    """One change per note, in the order given: its body and quotes (the words kept beside the entry), and the
    facts around them (in the entry's content). Each note is read in one query, whatever the number."""
    await session.flush()
    ids = list(dict.fromkeys(note_ids))
    loaded = await session.scalars(select(Note).where(_among(Note.id, ids)).execution_options(populate_existing=True))
    by_id = {note.id: note for note in loaded}
    papers = await _papers(session, ids)
    quotes: dict[uuid.UUID, list[str]] = {}
    for note_id, quoted in await session.execute(
        select(note_anchors.c.note_id, note_anchors.c.quoted_text)
        .where(_among(note_anchors.c.note_id, ids))
        .order_by(note_anchors.c.page)
    ):
        if quoted:
            quotes.setdefault(note_id, []).append(quoted)
    return [
        Change(
            kind,
            {
                "papers": sorted(papers.get(note.id, [])),
                "kind": note.kind,
                "color": note.color,
                "provenance": note.provenance,
                **({"source": source} if source else {}),
            },
            note_id=note.id,
            text=json.dumps({"body": note.body, "quotes": quotes.get(note.id, [])}, ensure_ascii=False),
        )
        for note in (by_id[i] for i in ids if i in by_id)
    ]


async def created(session: AsyncSession, note_ids: Sequence[uuid.UUID], *, source: str | None = None) -> None:
    """Call after the note's rows are flushed, just before the writer's commit."""
    await record(session, await _changes(session, "note.created", note_ids, source))


async def before_edit(session: AsyncSession, note_id: uuid.UUID) -> None:
    """Call before a note is changed. A note with no entry yet keeps its words as they are now, as `note.before`."""
    if await session.scalar(select(HistoryEntry.id).where(HistoryEntry.note_id == note_id).limit(1)) is None:
        await record(session, await _changes(session, "note.before", [note_id]))


async def edited(session: AsyncSession, note_id: uuid.UUID) -> None:
    """Call after the change is written, just before the writer's commit."""
    await record(session, await _changes(session, "note.edited", [note_id]))


async def deleted(session: AsyncSession, note_ids: Sequence[uuid.UUID]) -> None:
    """Call before the notes' rows go. Records `note.deleted`, then erases the words every entry of these notes kept,
    whoever wrote them."""
    ids = list(dict.fromkeys(note_ids))
    papers = await _papers(session, ids)
    changes = [Change("note.deleted", {"papers": sorted(papers.get(i, []))}, note_id=i) for i in ids]
    await record(session, changes)
    entries = select(HistoryEntry.id).where(_among(HistoryEntry.note_id, ids))
    await session.execute(delete(HistoryText).where(HistoryText.entry_id.in_(entries)))
