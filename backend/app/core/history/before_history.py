"""What happened before history was kept (M42.1 Task 8): a decided hit, a full-text verdict or a note that has no entry
of its own. These items have no time and no entry, so the timeline lists them last."""

import uuid

from sqlalchemy import String, cast, exists, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history.item import Item
from app.models import HistoryEntry, Note, Person, Workspace
from app.models.note import note_papers
from app.models.workspace_search import SearchRunEligibility, WorkspaceSearchHit, WorkspaceSearchRun


def _before(kind: str, row_id: str, me: Person, **fields) -> Item:
    # The values a row holds now, as what it was before history: the person's own, with no time.
    shown = {"status": None, "reason": None, "note": None, "text": None, "workspace": None, **fields}
    return Item(
        id=f"before-{kind}-{row_id}", at=None, who=me.name, is_me=True, made_by="person", accepted_ai=None,
        kind=kind, source=None, before_history=True, **shown,
    )  # fmt: skip


def _has_entry():
    """A hit with any entry of its own (the hit's screening history)."""
    return exists().where(HistoryEntry.hit_id == WorkspaceSearchHit.id)


async def _hits(session: AsyncSession, where, me: Person) -> list[Item]:
    """Decided hits with no entry about them: one decision.first each, with the hit's current values."""
    query = (
        select(WorkspaceSearchHit, Workspace.name)
        .outerjoin(Workspace, Workspace.id == WorkspaceSearchHit.workspace_id)
        .where(where, WorkspaceSearchHit.stage1_status.is_not(None), ~_has_entry())
    )  # fmt: skip
    return [
        _before(
            "decision.first", str(hit.id), me, status=hit.stage1_status, reason=hit.stage1_exclude_reason,
            note=hit.stage1_note, workspace=name,
        )
        for hit, name in (await session.execute(query)).all()
    ]  # fmt: skip


async def _full_text(session: AsyncSession, copies: set[uuid.UUID], me: Person) -> list[Item]:
    """Full-text verdicts with no entry for their paper and run: one decision.full_text each."""
    signed_run = cast(HistoryEntry.signed, JSONB)["content"]["run"].astext
    query = (
        select(SearchRunEligibility, Workspace.name)
        .join(WorkspaceSearchRun, WorkspaceSearchRun.id == SearchRunEligibility.search_run_id)
        .outerjoin(Workspace, Workspace.id == WorkspaceSearchRun.workspace_id)
        .where(
            SearchRunEligibility.paper_id.in_(copies),
            SearchRunEligibility.stage2_status.is_not(None),
            ~exists().where(
                HistoryEntry.kind == "decision.full_text",
                HistoryEntry.paper_id == SearchRunEligibility.paper_id,
                signed_run == cast(SearchRunEligibility.search_run_id, String),
            ),
        )
    )
    return [
        _before(
            "decision.full_text", f"{row.search_run_id}-{row.paper_id}", me, status=row.stage2_status,
            reason=row.stage2_exclude_reason, workspace=name,
        )
        for row, name in (await session.execute(query)).all()
    ]  # fmt: skip


async def _notes(session: AsyncSession, copies: set[uuid.UUID], me: Person) -> list[Item]:
    """Notes linked to the paper now with no entry of their own: one note.created each, with the current words."""
    query = (
        select(Note)
        .join(note_papers, note_papers.c.note_id == Note.id)
        .where(note_papers.c.paper_id.in_(copies), ~exists().where(HistoryEntry.note_id == Note.id))
        .distinct()
    )
    return [_before("note.created", str(note.id), me, text=note.body) for note in await session.scalars(query)]


async def for_paper(session: AsyncSession, copies: set[uuid.UUID], me: Person) -> list[Item]:
    return [
        *await _hits(session, WorkspaceSearchHit.paper_id.in_(copies), me),
        *await _full_text(session, copies, me),
        *await _notes(session, copies, me),
    ]


async def for_hit(session: AsyncSession, hit_id: uuid.UUID, me: Person) -> list[Item]:
    return await _hits(session, WorkspaceSearchHit.id == hit_id, me)
