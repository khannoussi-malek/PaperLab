"""Writing the permanent, signed record of changes, and checking one (M42.1).

A function that changes something tracked calls `record` last, just before its own commit: the change and its entries
are then saved together or not at all, and the series is locked only for a moment.
"""

import hashlib
import json
import os
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import String, case, cast, func, or_, select
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID, insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history import actor, keys, people
from app.domain.errors import InvalidInput
from app.models import HistoryEntry, HistorySeries, HistoryText, Person

FORMAT = 1
SALT_BYTES = 16


@dataclass(frozen=True)
class Change:
    """One tracked change. Kinds: decision.first, decision.full_text, criteria.changed, paper.added, paper.removed,
    note.created, note.edited, note.before (a note's words from before history was kept), note.deleted."""

    kind: str
    content: dict
    workspace_id: uuid.UUID | None = None  # None: the person's own series, for notes
    paper_id: uuid.UUID | None = None
    hit_id: uuid.UUID | None = None
    note_id: uuid.UUID | None = None
    text: str | None = None  # kept beside the entry, so it can be erased
    seen: tuple[str, ...] = ()  # what was on screen before a decision: "ai"
    accepted_ai: str | None = None  # the model whose suggestion this accepts

    @property
    def subject(self) -> str:
        """What the change is about; the same rule as `_SUBJECT` in SQL."""
        if self.kind == "decision.full_text":
            return f"{self.kind} {self.paper_id} {self.content['run']}"
        family = self.kind if self.kind == "decision.first" else self.kind.split(".")[0]
        about = {"decision.first": self.hit_id, "paper": self.paper_id, "note": self.note_id}.get(family)
        return f"{family} {about or ''}"


_KIND = HistoryEntry.kind
_SUBJECT = case(
    (
        _KIND == "decision.full_text",
        func.concat(_KIND, " ", HistoryEntry.paper_id, " ", cast(HistoryEntry.signed, JSONB)["content"]["run"].astext),
    ),
    (_KIND == "decision.first", func.concat(_KIND, " ", HistoryEntry.hit_id)),
    (_KIND.like("paper.%"), func.concat("paper ", HistoryEntry.paper_id)),
    (_KIND.like("note.%"), func.concat("note ", HistoryEntry.note_id)),
    else_=cast("criteria ", String),
)


def _canonical(body: dict) -> str:
    """Only for writing. A check uses the stored text as it is, never a rebuilt one."""
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def _text_hash(salt: bytes, text: str) -> str:
    return hashlib.sha256(salt + text.encode()).hexdigest()


async def _locked_series(session: AsyncSession, person: Person, workspace_id: uuid.UUID | None) -> HistorySeries:
    """The person's series for this workspace, made if missing, locked until the caller's commit: two changes at the
    same moment take their numbers one after the other."""
    query = (
        select(HistorySeries)
        .where(HistorySeries.person == person.id, HistorySeries.workspace_id.is_not_distinct_from(workspace_id))
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (series := await session.scalar(query)) is None:
        new = insert(HistorySeries).values(person=person.id, workspace_id=workspace_id)
        await session.execute(new.on_conflict_do_nothing())
        series = (await session.scalars(query)).one()
    return series


async def _latest(session: AsyncSession, series: HistorySeries, changes: Sequence[Change]) -> dict[str, uuid.UUID]:
    """The newest entry so far about each thing these changes touch."""

    def among(column, ids) -> object:
        # One array parameter: a bulk change can name more ids than Postgres takes parameters.
        return column == func.any(cast([i for i in ids if i is not None], ARRAY(UUID)))

    rows = await session.execute(
        select(_SUBJECT, HistoryEntry.id)
        .where(
            HistoryEntry.series_id == series.id,
            or_(
                among(HistoryEntry.hit_id, {c.hit_id for c in changes}),
                among(HistoryEntry.paper_id, {c.paper_id for c in changes}),
                among(HistoryEntry.note_id, {c.note_id for c in changes}),
                _KIND == "criteria.changed",
            ),
        )
        .order_by(HistoryEntry.number)
    )
    return dict(rows.tuples().all())


async def record(session: AsyncSession, changes: Sequence[Change]) -> list[HistoryEntry]:
    """Adds one signed entry per change, in order. Never commits: call it last, just before the caller's commit."""
    if not changes:
        return []
    person, mine = await people.me(session), await people.my_keys(session)
    by_workspace: dict[uuid.UUID | None, list[Change]] = {}
    for change in changes:
        by_workspace.setdefault(change.workspace_id, []).append(change)
    written: dict[int, HistoryEntry] = {}
    for workspace_id, group in by_workspace.items():
        series = await _locked_series(session, person, workspace_id)
        latest = await _latest(session, series, group)
        for change in group:
            entry, text = _entry(person, mine, series, change, latest.get(change.subject))
            latest[change.subject] = entry.id
            written[id(change)] = entry
            series.last_number, series.last_hash = entry.number, entry.hash
            session.add_all([entry, text] if text else [entry])
    await session.flush()
    return [written[id(change)] for change in changes]


def _entry(
    person: Person, mine: keys.Keys, series: HistorySeries, change: Change, based_on: uuid.UUID | None
) -> tuple[HistoryEntry, HistoryText | None]:
    entry_id, now, salt = uuid.uuid4(), datetime.now(UTC), os.urandom(SALT_BYTES)
    signed = _canonical({
        "v": FORMAT,
        "id": entry_id,
        "author": person.person_id,
        "series": series.id,
        "number": series.last_number + 1,
        "previous": series.last_hash.hex() if series.last_hash else None,
        "workspace": change.workspace_id,
        "kind": change.kind,
        "paper": change.paper_id,
        "hit": change.hit_id,
        "note": change.note_id,
        "content": change.content,
        "based_on": [based_on] if based_on else [],
        "made_by": actor.current(),
        "accepted_ai": change.accepted_ai,
        "seen": change.seen,
        "at": now.isoformat(),
        "text_hash": None if change.text is None else _text_hash(salt, change.text),
    })
    entry = HistoryEntry(
        id=entry_id,
        series_id=series.id,
        number=series.last_number + 1,
        signed=signed,
        hash=hashlib.sha256(signed.encode()).digest(),
        signature=keys.sign(mine, signed.encode()),
        kind=change.kind,
        workspace_id=change.workspace_id,
        paper_id=change.paper_id,
        hit_id=change.hit_id,
        note_id=change.note_id,
        created_at=now,
    )
    return entry, None if change.text is None else HistoryText(entry_id=entry_id, salt=salt, text=change.text)


def check_series(
    person_id: str, entries: Sequence[HistoryEntry], texts: Mapping[uuid.UUID, HistoryText]
) -> None:
    """Refuses a whole series, given in order, if an entry wasn't signed by this person, was changed, or is missing or
    out of place, or if a kept text isn't the one signed for. An erased text is fine."""
    previous, series = None, None
    for number, entry in enumerate(entries, start=1):
        data = entry.signed.encode()
        if not keys.is_signed_by(person_id, data, entry.signature):
            raise InvalidInput("history_bad_signature", number=number)
        body = json.loads(entry.signed)
        series = series or body["series"]
        in_place = (body["author"], body["series"], body["number"], body["previous"], body["id"])
        if in_place != (person_id, series, number, previous, str(entry.id)):
            raise InvalidInput("history_broken_chain", number=number)
        text = texts.get(entry.id)
        if text is not None and _text_hash(text.salt, text.text) != body["text_hash"]:
            raise InvalidInput("history_bad_text", number=number)
        previous = hashlib.sha256(data).hexdigest()
