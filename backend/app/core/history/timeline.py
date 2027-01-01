"""Reading the history of a paper or of a search result (M42.1 Task 8): signed entries, PDF arrivals and what came
before history was kept, newest first. Everything about an entry is read from its signed text, never the side columns.
"""

import json
import uuid
from dataclasses import replace
from datetime import datetime

from sqlalchemy import ARRAY, String, cast, literal, or_, select
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history import before_history, people
from app.core.history.item import Item
from app.core.papers import papers
from app.domain.errors import NotFound
from app.models import HistoryEntry, HistoryText, PaperEvent, PaperMerge, Person, Workspace
from app.models.note import note_papers
from app.models.workspace_search import WorkspaceSearchHit


async def of_paper(session: AsyncSession, paper_id: uuid.UUID) -> list[Item]:
    await papers.get_paper(session, paper_id)  # NotFound, or Gone for a merged paper
    copies = await _copies(session, paper_id)
    me = await people.me(session)
    dated = await _entry_items(session, await _paper_entries(session, copies), me)
    pdfs = await _pdf_items(session, copies)
    return _timeline(dated + pdfs, await before_history.for_paper(session, copies, me))


async def of_hit(session: AsyncSession, workspace_id: uuid.UUID, hit_id: uuid.UUID) -> list[Item]:
    hit = await session.get(WorkspaceSearchHit, hit_id)
    if hit is None or hit.workspace_id != workspace_id:
        raise NotFound(f"hit {hit_id} not found")
    me = await people.me(session)
    entries = await session.scalars(select(HistoryEntry).where(HistoryEntry.hit_id == hit_id))
    dated = await _entry_items(session, list(entries), me)
    return _timeline(dated, await before_history.for_hit(session, hit_id, me))


async def _copies(session: AsyncSession, paper_id: uuid.UUID) -> set[uuid.UUID]:
    """The paper and every copy merged into it, in as many steps as needed. UNION (not UNION ALL) ends a loop."""
    copies = select(literal(paper_id, UUID(as_uuid=True)).label("id")).cte("copies", recursive=True)
    parent = copies.alias("parent")
    step = select(PaperMerge.merged_id).join(parent, PaperMerge.kept_id == parent.c.id)
    copies = copies.union(step.where(PaperMerge.status == "merged"))
    return set(await session.scalars(select(copies.c.id)))


def _lists_copies(copies: set[uuid.UUID]):
    """The signed `papers` list of an entry holds one of these ids."""
    listed = cast(HistoryEntry.signed, JSONB)["content"]["papers"]
    return listed.has_any(cast([str(c) for c in copies], ARRAY(String)))


async def _paper_entries(session: AsyncSession, copies: set[uuid.UUID]) -> list[HistoryEntry]:
    """Entries about the papers, their hits, and their notes: a note is followed whole when any of its entries lists
    the paper or the note is linked to it now."""
    hits = select(WorkspaceSearchHit.id).where(WorkspaceSearchHit.paper_id.in_(copies))
    linked = select(note_papers.c.note_id).where(note_papers.c.paper_id.in_(copies))
    listed = select(HistoryEntry.note_id).where(HistoryEntry.note_id.is_not(None), _lists_copies(copies))
    query = select(HistoryEntry).where(
        or_(
            HistoryEntry.paper_id.in_(copies),
            HistoryEntry.hit_id.in_(hits),
            HistoryEntry.note_id.in_(linked),
            HistoryEntry.note_id.in_(listed),
        )
    )
    return list(await session.scalars(query))


async def _entry_items(session: AsyncSession, entries: list[HistoryEntry], me: Person) -> list[tuple]:
    """Each entry as an item, with its sort key (time, entry number)."""
    bodies = [json.loads(entry.signed) for entry in entries]
    authors = {body["author"] for body in bodies}
    by_id = {p.person_id: p for p in await session.scalars(select(Person).where(Person.person_id.in_(authors)))}
    workspace_ids = {uuid.UUID(body["workspace"]) for body in bodies if body["workspace"]}
    workspaces = await session.scalars(select(Workspace).where(Workspace.id.in_(workspace_ids)))
    names = {str(w.id): w.name for w in workspaces}
    texts_rows = await session.scalars(select(HistoryText).where(HistoryText.entry_id.in_([e.id for e in entries])))
    texts = {str(t.entry_id): t.text for t in texts_rows}
    items, begun = [], set()
    for body in sorted(bodies, key=_when):
        item = _entry_item(body, by_id.get(body["author"]), me, names, texts)
        if body["kind"] == "note.before":  # written at the first edit, about the words until then
            item = replace(item, at=None, before_history=True)
        subject = (body["kind"], body["hit"] or (body["paper"], body["content"].get("run")))
        if body["kind"].startswith("decision.") and subject not in begun:
            begun.add(subject)
            items += [(_when(body), old) for old in _earlier_decision(body, item)]
        items.append((_when(body), item))
    return items


def _when(body: dict) -> tuple[datetime, int]:
    return datetime.fromisoformat(body["at"]), body["number"]


def _earlier_decision(body: dict, item: Item) -> list[Item]:
    """The first entry about a result names the decision it replaced: one made before history was kept."""
    before = body["content"].get("before") or {}
    if before.get("status") is None:
        return []
    return [replace(
        item, id=f"before-{item.id}", at=None, made_by="person", accepted_ai=None, source=None, before_history=True,
        status=before["status"], reason=before.get("reason"), note=before.get("note"),
    )]  # fmt: skip


def _entry_item(body: dict, person: Person | None, me: Person, names: dict, texts: dict) -> Item:
    content = body["content"]
    raw_text = texts.get(body["id"])
    return Item(
        id=body["id"],
        at=datetime.fromisoformat(body["at"]),
        who=person.name if person else None,
        is_me=person is not None and people.is_me(person, me),
        made_by=body["made_by"],
        accepted_ai=body["accepted_ai"],
        kind=body["kind"],
        workspace=names.get(body["workspace"]),
        status=content.get("status"),
        reason=content.get("reason"),
        note=content.get("note"),
        text=None if raw_text is None else json.loads(raw_text)["body"],
        source=content.get("source"),
        before_history=False,
    )


async def _pdf_items(session: AsyncSession, copies: set[uuid.UUID]) -> list[tuple]:
    """A PDF that was attached: made by hand ("manual") or found automatically, as the Details dialog reads it."""
    query = select(PaperEvent).where(PaperEvent.paper_id.in_(copies), PaperEvent.kind == "pdf_attached")
    items = []
    for event in await session.scalars(query):
        how = event.detail.get("how")
        item = Item(
            id=str(event.id), at=event.created_at, who=None, is_me=False,
            made_by="person" if how == "manual" else "automatic", accepted_ai=None, kind="pdf.added", workspace=None,
            status=None, reason=None, note=None, text=None, source=None if how is None else str(how),
            before_history=False,
        )  # fmt: skip
        items.append(((event.created_at, 0), item))
    return items


def _timeline(dated: list[tuple], before: list[Item]) -> list[Item]:
    """Newest first, then by entry number; what came before history was kept goes last."""
    ordered = sorted(dated, key=lambda pair: pair[0], reverse=True)
    kept = [item for _, item in ordered if not item.before_history]
    return kept + [item for _, item in ordered if item.before_history] + before
