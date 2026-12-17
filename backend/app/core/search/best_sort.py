"""The hit list "Best venues first" (M91): hits that mention the whole query, then those linked to two or more of the
owner's papers by citation (M92), then by venue tier (1 top … 5
unranked, not yet ranked last), then the AI's score, then found order. Pages by a keyset cursor over those keys,
like ai_sort. Nothing is hidden: a partial match or an unranked venue only comes later. A hit with no match verdict
(a snowball hit has no query; an older one the hourly job hasn't checked yet) counts as a full match."""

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
GRAPH_STRONG = 2

_PARTIAL = case((Hit.query_match.is_(False), 1), else_=0)
# M92: linked to two or more of the owner's papers by citation: measured on topic, so ahead of any venue tier
_GRAPH = case((Hit.graph_links >= GRAPH_STRONG, 0), else_=1)
_TIER = func.coalesce(ExternalRef.venue_tier, NOT_RANKED)
_RELEVANCE = -func.coalesce(Hit.suggestion_relevance, 0)
BEST_ORDER = (_PARTIAL, _GRAPH, _TIER, _RELEVANCE, Hit.first_seen_at, Hit.id)


def encode_cursor(hit: Hit, ref: ExternalRef | None) -> str:
    tier = ref.venue_tier if ref and ref.venue_tier is not None else NOT_RANKED
    graph = 0 if (hit.graph_links or 0) >= GRAPH_STRONG else 1
    key = [1 if hit.query_match is False else 0, graph, tier, -(hit.suggestion_relevance or 0),
           hit.first_seen_at.isoformat(), str(hit.id)]  # fmt: skip
    return base64.urlsafe_b64encode(json.dumps(key).encode()).decode()


def after_cursor(cursor: str):
    """A SQL condition selecting the hits strictly after the cursor's hit in this order."""
    try:
        partial, graph, tier, rel, seen, hit_id = json.loads(base64.urlsafe_b64decode(cursor.encode()))
        if not (partial in (0, 1) and graph in (0, 1) and isinstance(tier, int) and isinstance(rel, int)):
            raise ValueError
        key = (partial, graph, tier, rel, datetime.fromisoformat(seen), uuid.UUID(hit_id))
    except (binascii.Error, ValueError, TypeError, UnicodeDecodeError) as exc:
        raise InvalidInput("invalid pagination cursor") from exc
    return tuple_(*BEST_ORDER) > tuple_(*key)
