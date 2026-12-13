"""A few unscreened hits picked at random, to check what the ranking left behind before screening stops."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.search.hit_ranking import is_positive
from app.core.search.search_hits import _hit_out_dict
from app.domain.errors import NotFound
from app.models.references import ExternalRef
from app.models.workspace import Workspace
from app.models.workspace_search import WorkspaceSearchHit

SAMPLE = 5


async def spot_check(session: AsyncSession, workspace_id: uuid.UUID, since: datetime | None = None) -> dict:
    """The sample that started at `since` (now, when a new one starts). Nothing is stored: the same start gives the
    same hits from the pool as it stood then, so deciding one never pulls in another.

    ponytail: a hit decided before `since` and changed after it can join, because its old decision time is gone."""
    if await session.get(Workspace, workspace_id) is None:
        raise NotFound(f"workspace {workspace_id} not found")
    as_of = since or datetime.now(timezone.utc)
    hit = WorkspaceSearchHit
    rows = (await session.execute(
        select(hit, ExternalRef)
        .join(ExternalRef, hit.external_ref_id == ExternalRef.id, isouter=True)
        .where(
            hit.workspace_id == workspace_id,
            hit.first_seen_at <= as_of,
            or_(hit.stage1_status.is_(None), hit.stage1_decided_at > as_of),
        )
        .order_by(func.md5(cast(hit.id, String) + as_of.astimezone(timezone.utc).isoformat()))
        .limit(SAMPLE)
    )).all()
    return {
        "items": [_hit_out_dict(h, ref) for h, ref in rows if h.stage1_status is None],
        "size": len(rows),
        "checked": sum(h.stage1_status is not None for h, _ in rows),
        "relevant": sum(is_positive(h.stage1_status) is True for h, _ in rows),
        "as_of": as_of,
    }
