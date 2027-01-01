"""Screening decisions as history entries (M42.1): what a hit or a full-text verdict was before, and what it became.

A caller takes `before` before it changes anything, then calls these just before its own commit. A row whose values
didn't change records nothing, so a priority-only edit leaves no entry.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history.record import Change, record
from app.models.workspace_search import SearchRunEligibility, WorkspaceSearchHit


@dataclass(frozen=True)
class Decision:
    status: str | None
    reason: str | None
    note: str | None


NOTHING = Decision(None, None, None)


def decision_of(hit: WorkspaceSearchHit) -> Decision:
    return Decision(hit.stage1_status, hit.stage1_exclude_reason, hit.stage1_note)


def _before(old: Decision, *, with_note: bool) -> dict:
    fields = {"status": old.status, "reason": old.reason}
    return {**fields, "note": old.note} if with_note else fields


def _with_source(content: dict, source: str | None) -> dict:
    return content if source is None else {**content, "source": source}


async def first_decisions(
    session: AsyncSession,
    hits: Sequence[WorkspaceSearchHit],
    before: Mapping[uuid.UUID, Decision],
    *,
    accepted_ai: bool = False,
    source: str | None = None,
) -> None:
    changes = []
    for hit in hits:
        old, now = before.get(hit.id, NOTHING), decision_of(hit)
        if now == old:
            continue
        content = _with_source(
            {"status": now.status, "reason": now.reason, "note": now.note, "before": _before(old, with_note=True)},
            source,
        )
        changes.append(Change(
            "decision.first", content, workspace_id=hit.workspace_id, paper_id=hit.paper_id, hit_id=hit.id,
            seen=("ai",) if hit.suggestion is not None else (),
            accepted_ai=hit.suggestion_model if accepted_ai else None,
        ))  # fmt: skip
    await record(session, changes)


async def full_text_decisions(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    rows: Sequence[SearchRunEligibility],
    before: Mapping[tuple[uuid.UUID, uuid.UUID], Decision],
    *,
    source: str | None = None,
) -> None:
    changes = []
    for row in rows:
        key = (row.paper_id, row.search_run_id)
        old, now = before.get(key, NOTHING), Decision(row.stage2_status, row.stage2_exclude_reason, None)
        if now == old:
            continue
        content = _with_source(
            {
                "run": str(row.search_run_id),
                "status": now.status,
                "reason": now.reason,
                "before": _before(old, with_note=False),
            },
            source,
        )
        changes.append(Change("decision.full_text", content, workspace_id=workspace_id, paper_id=row.paper_id))
    await record(session, changes)
