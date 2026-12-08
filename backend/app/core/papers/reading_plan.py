"""The pass-2 reading plan (M81 §5): the paper's background lines and questions, and the reader's one act on each
item: a mark, a keep, an edit, a done tick or a delete. Only this module and app.core.papers.background write
reading_plan_items."""

import uuid

from sqlalchemy import case, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.notes.notes import edited_provenance
from app.core.papers.papers import get_paper
from app.domain.errors import InvalidInput, NotFound
from app.models import ExternalRef, ReadingPlanItem
from app.models.references import paper_references

MAX_TEXT = 300
MARKS = ("known", "look_up", "skip")


def _question(text: str) -> str:
    """A reader's question, stripped: it must be non-blank, at most MAX_TEXT characters and end with a question mark."""
    text = text.strip()
    if not text:
        raise InvalidInput("empty_question")
    if len(text) > MAX_TEXT:
        raise InvalidInput("question_too_long")
    if not text.endswith("?"):
        raise InvalidInput("not_a_question")
    return text


def _background_text(text: str) -> str:
    text = text.strip()
    if not text:
        raise InvalidInput("empty_text")
    if len(text) > MAX_TEXT:
        raise InvalidInput("text_too_long")
    return text


async def list_plan(session: AsyncSession, paper_id: uuid.UUID):
    """The paper's items as (item, ref) pairs, background first, then in reading-plan order, and whether the paper has
    any cited reference stored. The ref is joined now, so a library import shows at once and a deleted ref reads
    as None. Raises NotFound."""
    await get_paper(session, paper_id)
    query = (
        select(ReadingPlanItem, ExternalRef)
        .outerjoin(ExternalRef, ExternalRef.id == ReadingPlanItem.ref_id)
        .where(ReadingPlanItem.paper_id == paper_id)
        .order_by(
            case((ReadingPlanItem.kind == "background", 0), else_=1),
            ReadingPlanItem.created_at,
            ReadingPlanItem.id,
        )
    )
    pairs = [tuple(row) for row in (await session.execute(query)).all()]
    has_refs = await session.scalar(
        select(exists().where(paper_references.c.paper_id == paper_id, paper_references.c.direction == "cites"))
    )
    return pairs, bool(has_refs)


async def add_question(session: AsyncSession, paper_id: uuid.UUID, text: str) -> ReadingPlanItem:
    """A question the reader wrote: kept, human. Raises NotFound, InvalidInput(empty_question | question_too_long |
    not_a_question). Commits."""
    await get_paper(session, paper_id)
    item = ReadingPlanItem(
        paper_id=paper_id, kind="question", text=_question(text), provenance="human", state="kept"
    )  # fmt: skip
    session.add(item)
    await session.commit()
    await session.refresh(item)
    return item


async def _item(session: AsyncSession, item_id: uuid.UUID) -> ReadingPlanItem:
    item = await session.get(ReadingPlanItem, item_id)
    if item is None:
        raise NotFound("plan_item_not_found")
    return item


def _checked(item: ReadingPlanItem, changes: dict) -> dict:
    """The changes, refused before anything is written when the item's kind or state doesn't allow them; the text
    checked and stripped."""
    if not changes:
        raise InvalidInput("nothing_to_change")
    if "mark" in changes and item.kind == "question":
        raise InvalidInput("mark_on_question")
    if "state" in changes and (item.kind == "background" or item.state == "kept"):
        raise InvalidInput("bad_state")
    if "text" in changes:
        checker = _question if item.kind == "question" else _background_text
        return {**changes, "text": checker(changes["text"])}
    return changes


def _apply(item: ReadingPlanItem, changes: dict) -> None:
    if "text" in changes:
        item.text = changes["text"]
        item.provenance = edited_provenance(item.provenance)
    if "mark" in changes:
        item.mark = changes["mark"]
    if "state" in changes:
        item.state = changes["state"]
    if "done" in changes:
        item.done_at = func.now() if changes["done"] else None


async def patch_item(session: AsyncSession, item_id: uuid.UUID, changes: dict) -> ReadingPlanItem:
    """Applies the set fields of a PlanPatch (its None fields are not changes). Raises NotFound(plan_item_not_found),
    InvalidInput(nothing_to_change | mark_on_question | bad_state | empty_question | question_too_long |
    not_a_question | empty_text | text_too_long). Commits."""
    item = await _item(session, item_id)
    _apply(item, _checked(item, changes))
    await session.commit()
    await session.refresh(item)
    return item


async def delete_item(session: AsyncSession, item_id: uuid.UUID) -> None:
    """Drops a suggested question or removes the reader's own (spec §5.2). Raises NotFound(plan_item_not_found),
    InvalidInput(not_removable) for a concept or a kept AI question. Commits."""
    item = await _item(session, item_id)
    if item.kind != "question" or (item.state != "suggested" and item.provenance != "human"):
        raise InvalidInput("not_removable")
    await session.delete(item)
    await session.commit()
