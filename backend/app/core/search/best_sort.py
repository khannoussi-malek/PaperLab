"""The hit list's default order, "Best for this workspace" (M91 as "Best venues first", rebuilt 2026-12-29):

1. Citation links, most first (M92), counting less for papers everyone cites (citation_graph.rank_of).
2. Fit: how much the hit reads like the papers the owner already trusts (similarity.py), nudged by whether it
   mentions the whole search, its venue tier and the AI's score. On nine workspaces, with half the trusted papers
   hidden, this put 106 of them in the top 100 and 174 in the top 300; match, then venue, then AI score as strict
   keys put 41 and 65. On the owner's own decisions venue alone was close to a coin toss (AUC 0.48-0.73).
3. Found order.

Pages by a keyset cursor over those keys, like ai_sort. Nothing is hidden: everything only comes later.
"""

import base64
import binascii
import json
import uuid
from datetime import datetime

from sqlalchemy import case, func, tuple_

from app.domain.errors import InvalidInput
from app.models.references import ExternalRef
from app.models.workspace_search import WorkspaceSearchHit as Hit

NOT_RANKED = 6  # sorts after tier 5: a hit whose venue hasn't been ranked yet

# points of fit, against a similarity of about 1000 for the workspace's most similar hits
MATCH_POINTS = 150  # the hit mentions every part of the search, or was not found by one
UNKNOWN_POINTS = 75  # checked, but there is no abstract to tell by yet
TIER_POINTS = 30  # lost per venue tier: 30 for a top venue, 180 for one not ranked
AI_POINTS = 100  # per point of the AI's 1-5 score

_LINKS = -func.coalesce(Hit.graph_rank, Hit.graph_links * 100, 0)
_FIT = -(
    func.coalesce(Hit.similarity, 0)
    + case(
        (Hit.query_match.is_(True), MATCH_POINTS),
        (Hit.query_match.is_(False), 0),
        (Hit.query_checked_at.is_not(None), UNKNOWN_POINTS),
        else_=MATCH_POINTS,
    )
    - TIER_POINTS * func.coalesce(ExternalRef.venue_tier, NOT_RANKED)
    + AI_POINTS * func.coalesce(Hit.suggestion_relevance, 0)
)
BEST_ORDER = (_LINKS, _FIT, Hit.first_seen_at, Hit.id)


def _match_points(hit: Hit) -> int:
    if hit.query_match is not None:
        return MATCH_POINTS if hit.query_match else 0
    return UNKNOWN_POINTS if hit.query_checked_at is not None else MATCH_POINTS


def _fit(hit: Hit, ref: ExternalRef | None) -> int:
    """_FIT in Python, for the cursor."""
    tier = ref.venue_tier if ref and ref.venue_tier is not None else NOT_RANKED
    return (hit.similarity or 0) + _match_points(hit) - TIER_POINTS * tier + AI_POINTS * (hit.suggestion_relevance or 0)


def encode_cursor(hit: Hit, ref: ExternalRef | None) -> str:
    links = hit.graph_rank if hit.graph_rank is not None else (hit.graph_links or 0) * 100
    key = [-links, -_fit(hit, ref), hit.first_seen_at.isoformat(), str(hit.id)]
    return base64.urlsafe_b64encode(json.dumps(key).encode()).decode()


def after_cursor(cursor: str):
    """A SQL condition selecting the hits strictly after the cursor's hit in this order."""
    try:
        links, fit, seen, hit_id = json.loads(base64.urlsafe_b64decode(cursor.encode()))
        if not (isinstance(links, int) and isinstance(fit, int)):
            raise ValueError
        key = (links, fit, datetime.fromisoformat(seen), uuid.UUID(hit_id))
    except (binascii.Error, ValueError, TypeError, UnicodeDecodeError) as exc:
        raise InvalidInput("invalid pagination cursor") from exc
    return tuple_(*BEST_ORDER) > tuple_(*key)
