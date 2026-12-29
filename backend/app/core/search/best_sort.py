"""The hit list's default order, "Best venues first" (M91, reordered in M92b after reading live results):

1. Citation links, most first (M92), counting less for papers everyone cites (citation_graph.rank_of): being linked
   to more of the owner's papers is the strongest relevance signal measured (27 of 96 held-out papers in the top
   100, against 9 for keyword order).
2. Match: a confirmed match, then unknown (no abstract to judge by yet), then a partial match. A hit that had no
   query to match (snowballed, or found by citation) counts as a match. Unknown used to tie with confirmed, and on
   live 13 of the first 25 were top-venue unknowns, mostly off topic.
3. Venue tier (1 top … 5 unranked, not yet ranked last), then the AI's score, then found order.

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

_LINKS = -func.coalesce(Hit.graph_rank, Hit.graph_links * 100, 0)
_MATCH = case(
    (Hit.query_match.is_(True), 0),
    (Hit.query_match.is_(False), 2),
    (Hit.query_checked_at.is_not(None), 1),  # checked, but nothing to judge by yet
    else_=0,  # no query to match
)
_TIER = func.coalesce(ExternalRef.venue_tier, NOT_RANKED)
_RELEVANCE = -func.coalesce(Hit.suggestion_relevance, 0)
BEST_ORDER = (_LINKS, _MATCH, _TIER, _RELEVANCE, Hit.first_seen_at, Hit.id)


def _match(hit: Hit) -> int:
    if hit.query_match is not None:
        return 0 if hit.query_match else 2
    return 1 if hit.query_checked_at is not None else 0


def encode_cursor(hit: Hit, ref: ExternalRef | None) -> str:
    tier = ref.venue_tier if ref and ref.venue_tier is not None else NOT_RANKED
    links = hit.graph_rank if hit.graph_rank is not None else (hit.graph_links or 0) * 100
    key = [-links, _match(hit), tier, -(hit.suggestion_relevance or 0),
           hit.first_seen_at.isoformat(), str(hit.id)]  # fmt: skip
    return base64.urlsafe_b64encode(json.dumps(key).encode()).decode()


def after_cursor(cursor: str):
    """A SQL condition selecting the hits strictly after the cursor's hit in this order."""
    try:
        links, match, tier, rel, seen, hit_id = json.loads(base64.urlsafe_b64decode(cursor.encode()))
        if not (isinstance(links, int) and match in (0, 1, 2) and isinstance(tier, int) and isinstance(rel, int)):
            raise ValueError
        key = (links, match, tier, rel, datetime.fromisoformat(seen), uuid.UUID(hit_id))
    except (binascii.Error, ValueError, TypeError, UnicodeDecodeError) as exc:
        raise InvalidInput("invalid pagination cursor") from exc
    return tuple_(*BEST_ORDER) > tuple_(*key)
