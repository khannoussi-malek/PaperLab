"""How much each search hit reads like the papers the owner already trusts: the workspace's library and the hits
marked relevant. The default order leads with it (best_sort).

TF-IDF cosine between a hit's title and abstract and the centroid of the trusted papers' texts, scaled so the
workspace's most similar hits are near 1000. Measured 2026-12-29 on nine workspaces, half the trusted papers hidden:
65 of them in the top 300 when venue led the order, 188 with this first and match, venue and AI score as nudges.

Read in two passes of CHUNK hits, so a 276k-hit workspace needs its vocabulary in memory, never its texts.
"""

import asyncio
import hashlib
import logging
import math
import uuid
from collections import Counter
from collections.abc import AsyncIterator, Iterable

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.search.screening_rank import tokens
from app.models import Paper, workspace_papers
from app.models.references import ExternalRef
from app.models.workspace import Workspace
from app.models.workspace_search import WorkspaceSearchHit as Hit

logger = logging.getLogger(__name__)

MIN_TRUSTED = 2
CHUNK = 5000
SCALE = 1000  # the score of a hit as similar as the workspace's most similar thousandth
TOP_SHARE = 0.001
STEP = 10  # scores are rounded to this, so one more trusted paper doesn't rewrite every row
SHORT = 5  # words at which a text counts half; 2 to 10 measured alike
MAX_SCORE = 30_000  # the column is a smallint

Centroid = dict[str, float]


def _text(title: str | None, abstract: str | None) -> str:
    return f"{title or ''} {abstract or ''}"


def _idf(df: Counter[str], documents: int, word: str) -> float:
    return math.log((1 + documents) / (1 + df[word])) + 1


def _vector(text: str, df: Counter[str], documents: int) -> dict[str, float]:
    """The text's L2-normalised TF-IDF weights, as screening_rank.features() computes them."""
    weights = {word: tf * _idf(df, documents, word) for word, tf in Counter(tokens(text)).items()}
    norm = math.sqrt(sum(w * w for w in weights.values())) or 1.0
    return {word: w / norm for word, w in weights.items()}


def centroid(texts: Iterable[str], df: Counter[str], documents: int) -> Centroid:
    total: Counter[str] = Counter()
    for text in texts:
        total.update(_vector(text, df, documents))
    norm = math.sqrt(sum(w * w for w in total.values())) or 1.0
    return {word: w / norm for word, w in total.items()}


def closeness(text: str, middle: Centroid, df: Counter[str], documents: int) -> float:
    """The cosine, less for a text of few words: a bare title "Creativity" is all topic and says nothing, and 77 of
    SE Creativity's first 100 were such titles without this."""
    vector = _vector(text, df, documents)
    cosine = sum(w * middle.get(word, 0.0) for word, w in vector.items())
    return cosine * len(vector) / (len(vector) + SHORT)


def scaled(found: list[float]) -> list[int]:
    """Closeness as scores: SCALE for the TOP_SHARE-th most similar, rounded to STEP."""
    if not found:
        return []
    top = sorted(found, reverse=True)[int(len(found) * TOP_SHARE)] or 1.0
    return [min(MAX_SCORE, STEP * round(SCALE * c / top / STEP)) for c in found]


async def _trusted(session: AsyncSession, workspace_id: uuid.UUID) -> list[tuple[str, str]]:
    """(id, text) of each library paper and each hit marked relevant that isn't one of those papers."""
    papers = await session.execute(
        select(Paper.id, Paper.title, Paper.abstract)
        .join(workspace_papers, workspace_papers.c.paper_id == Paper.id)
        .where(workspace_papers.c.workspace_id == workspace_id)
    )
    found = {str(row.id): _text(row.title, row.abstract) for row in papers}
    hits = await session.execute(
        select(Hit.id, Hit.paper_id, ExternalRef.title, ExternalRef.abstract)
        .join(ExternalRef, ExternalRef.id == Hit.external_ref_id)
        .where(Hit.workspace_id == workspace_id, Hit.stage1_status == "relevant")
    )
    found |= {str(row.id): _text(row.title, row.abstract) for row in hits if str(row.paper_id) not in found}
    return sorted(found.items())


async def _basis(session: AsyncSession, workspace_id: uuid.UUID, trusted: list[tuple[str, str]]) -> str:
    """What the scores depend on: the trusted papers, and how many hits and abstracts there are."""
    counts = await session.execute(
        select(func.count(Hit.id), func.count(ExternalRef.abstract))
        .join(ExternalRef, ExternalRef.id == Hit.external_ref_id, isouter=True)
        .where(Hit.workspace_id == workspace_id)
    )
    return hashlib.sha1(repr((tuple(counts.one()), trusted)).encode()).hexdigest()


async def _hits(session: AsyncSession, workspace_id: uuid.UUID) -> AsyncIterator[list]:
    query = (
        select(Hit.id, Hit.similarity, func.coalesce(ExternalRef.title, Hit.normalized_title).label("title"),
               ExternalRef.abstract)
        .join(ExternalRef, ExternalRef.id == Hit.external_ref_id, isouter=True)
        .where(Hit.workspace_id == workspace_id)
    )  # fmt: skip
    async for rows in (await session.stream(query.execution_options(yield_per=CHUNK))).partitions():
        yield rows


def _count_words(rows: list) -> Counter[str]:
    return Counter(word for row in rows for word in set(tokens(_text(row.title, row.abstract))))


async def score(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    """Brings the workspace's scores up to date. Returns the number of hits whose score changed; 0 without a look at
    the hits when neither they nor the trusted papers changed, or with fewer than MIN_TRUSTED papers to compare to."""
    workspace = await session.get(Workspace, workspace_id)
    if workspace is None:
        return 0
    trusted = await _trusted(session, workspace_id)
    basis = await _basis(session, workspace_id, trusted)
    if workspace.similarity_basis == basis:
        return 0
    if len(trusted) < MIN_TRUSTED:  # papers were taken out: scores against them say nothing any more
        gone = update(Hit).where(Hit.workspace_id == workspace_id, Hit.similarity.is_not(None)).values(similarity=None)
        cleared = (await session.execute(gone)).rowcount
        workspace.similarity_basis = basis
        await session.commit()
        return cleared
    texts = [text for _, text in trusted]
    df, documents = Counter(word for text in texts for word in set(tokens(text))), len(texts)
    async for rows in _hits(session, workspace_id):
        df.update(await asyncio.to_thread(_count_words, rows))
        documents += len(rows)
    middle = await asyncio.to_thread(centroid, texts, df, documents)

    def compare(rows: list) -> list[float]:
        return [closeness(_text(row.title, row.abstract), middle, df, documents) for row in rows]

    held: list[tuple[uuid.UUID, int | None]] = []
    found: list[float] = []
    async for rows in _hits(session, workspace_id):
        found += await asyncio.to_thread(compare, rows)
        held += [(row.id, row.similarity) for row in rows]
    changed = [
        {"id": hit_id, "similarity": new}
        for (hit_id, old), new in zip(held, scaled(found), strict=True)
        if old != new
    ]
    for start in range(0, len(changed), CHUNK):
        await session.execute(update(Hit), changed[start : start + CHUNK])
        await session.commit()  # a chunk at a time, so nobody screening waits for the whole pool
    workspace.similarity_basis = basis
    await session.commit()
    return len(changed)


async def score_quietly(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    """score() for the end of a job whose own work is already committed: a failure is logged, never raised."""
    try:
        return await score(session, workspace_id)
    except Exception:
        logger.exception("similarity scores of workspace %s not updated", workspace_id)
        await session.rollback()
        return 0


async def workspaces_with_hits(session: AsyncSession) -> list[uuid.UUID]:
    """Workspaces that have search hits to order; read-only ones too, whose list is read as much as any."""
    has_hits = select(Hit.id).where(Hit.workspace_id == Workspace.id).exists()
    return list(await session.scalars(select(Workspace.id).where(has_hits)))
