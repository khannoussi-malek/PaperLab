"""Recording changes and checking the record (M42.1)."""

import asyncio
import json
import time
import uuid

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from test_invariants import alembic

from app.core.history import actor, keys, people
from app.core.history.record import Change, check_series, record
from app.domain.errors import InvalidInput
from app.models import HistoryEntry, HistorySeries, HistoryText, Workspace

pytestmark = pytest.mark.anyio
P1, P2, P3 = (uuid.UUID(int=n) for n in (1, 2, 3))


@pytest.fixture
async def workspace(session) -> uuid.UUID:
    return await new_workspace(session)


async def new_workspace(session) -> uuid.UUID:
    workspace = Workspace(name=f"History {uuid.uuid4().hex[:8]}")
    session.add(workspace)
    await session.flush()
    return workspace.id


def added(workspace_id, paper_id) -> Change:
    return Change("paper.added", {}, workspace_id=workspace_id, paper_id=paper_id)


def removed(workspace_id, paper_id) -> Change:
    return Change("paper.removed", {}, workspace_id=workspace_id, paper_id=paper_id)


def copy(entry: HistoryEntry, **changed) -> HistoryEntry:
    kept = {c: getattr(entry, c) for c in ("id", "signed", "signature", "hash", "number")}
    return HistoryEntry(**{**kept, **changed})


async def test_entries_are_numbered_linked_and_signed(session, workspace):
    first, second = await record(session, [added(workspace, P1), added(workspace, P2)])
    [third] = await record(session, [removed(workspace, P1)])
    assert [e.number for e in (first, second, third)] == [1, 2, 3]
    body = json.loads(third.signed)
    assert body["previous"] == second.hash.hex() and body["based_on"] == [str(first.id)]
    me = await people.me(session)
    assert body["author"] == me.person_id and body["made_by"] == "person" and body["v"] == 1
    check_series(me.person_id, [first, second, third], {})


async def test_entries_read_back_from_the_database_still_check(session, workspace):
    awkward = {"reason": "ünïcode \u2028 \"quotes\" \\ 日本語 🧪", "n": 1}
    await record(session, [Change("criteria.changed", awkward, workspace_id=workspace) for _ in range(3)])
    session.expunge_all()
    entries = list(await session.scalars(select(HistoryEntry).order_by(HistoryEntry.number)
                                         .where(HistoryEntry.workspace_id == workspace)))
    check_series((await people.me(session)).person_id, entries, {})
    assert json.loads(entries[2].signed)["content"] == awkward
    assert json.loads(entries[2].signed)["based_on"] == [str(entries[1].id)]


def _bodies_differ(entries):
    return [entries[0], copy(entries[1], signed=entries[1].signed.replace(str(P2), str(P3))), entries[2]]


@pytest.mark.parametrize(
    "damage, error",
    [
        (_bodies_differ, "history_bad_signature"),
        (lambda es: [es[0], es[2]], "history_broken_chain"),
        (lambda es: es[1:], "history_broken_chain"),
        (lambda es: [es[1], es[0], es[2]], "history_broken_chain"),
        (lambda es: [es[0], es[0], es[1]], "history_broken_chain"),
        (lambda es: [es[0], copy(es[1], id=uuid.uuid4()), es[2]], "history_broken_chain"),
    ],
)
async def test_a_damaged_history_is_noticed(session, workspace, damage, error):
    entries = await record(session, [added(workspace, P1), added(workspace, P2), removed(workspace, P1)])
    with pytest.raises(InvalidInput, match=error):
        check_series((await people.me(session)).person_id, damage(entries), {})


async def test_nobody_can_write_as_someone_else(session, workspace):
    entries = await record(session, [added(workspace, P1)])
    forger = keys.generate()
    forged = [copy(entries[0], signature=keys.sign(forger, entries[0].signed.encode()))]
    for claimed in ((await people.me(session)).person_id, forger.person_id):
        with pytest.raises(InvalidInput):
            check_series(claimed, forged, {})


async def test_erased_text_still_checks_but_changed_text_does_not(session):
    [entry] = await record(session, [Change("note.created", {}, note_id=uuid.uuid4(), text="my words")])
    me = (await people.me(session)).person_id
    text = await session.get_one(HistoryText, entry.id)
    assert "my words" not in entry.signed
    check_series(me, [entry], {entry.id: text})
    check_series(me, [entry], {})
    with pytest.raises(InvalidInput, match="history_bad_text"):
        check_series(me, [entry], {entry.id: HistoryText(entry_id=entry.id, salt=text.salt, text="my word")})


async def test_a_rolled_back_change_leaves_no_entry_and_no_gap(session, workspace):
    with pytest.raises(RuntimeError):
        async with session.begin_nested():
            await record(session, [added(workspace, P1)])
            raise RuntimeError("the change itself failed")
    assert await session.scalar(select(func.count()).where(HistoryEntry.workspace_id == workspace)) == 0
    [entry] = await record(session, [added(workspace, P1)])
    assert entry.number == 1 and json.loads(entry.signed)["previous"] is None


async def test_each_workspace_and_the_notes_have_their_own_series(session, workspace):
    other, note = await new_workspace(session), Change("note.created", {}, note_id=P1, text="x")
    entries = await record(session, [added(workspace, P1), added(other, P1), note, added(workspace, P2)])
    assert [e.number for e in entries] == [1, 1, 1, 2]
    assert json.loads(entries[1].signed)["based_on"] == []


async def test_full_text_decisions_of_two_searches_are_separate(session, workspace):
    def decision(run):
        return Change("decision.full_text", {"run": run, "status": "include"}, workspace_id=workspace, paper_id=P1)

    a, b, again, kept = await record(session, [decision("r1"), decision("r2"), decision("r1"), added(workspace, P1)])
    [later] = await record(session, [decision("r2")])
    assert [json.loads(e.signed)["based_on"] for e in (a, b, again, kept, later)] == [
        [], [], [str(a.id)], [], [str(b.id)]
    ]


async def test_claude_and_automatic_changes_say_so(session, workspace):
    with actor.acting_as("claude"):
        [entry] = await record(session, [added(workspace, P1)])
    assert json.loads(entry.signed)["made_by"] == "claude" and actor.current() == "person"


async def test_nothing_to_record_writes_nothing(session):
    assert await record(session, []) == []


async def test_ten_thousand_entries_are_quick(session, workspace):
    changes = [
        Change("decision.first", {"status": "relevant"}, workspace_id=workspace, hit_id=uuid.uuid4())
        for _ in range(10_000)
    ]
    start = time.monotonic()
    await record(session, changes)
    await record(session, changes[:5])  # finding what these answer stays quick too
    assert time.monotonic() - start < 10


async def test_two_writers_at_once_leave_no_gap(scratch_url):
    alembic(scratch_url.render_as_string(hide_password=False), "upgrade", "head")
    engine = create_async_engine(scratch_url)
    async with AsyncSession(engine) as setup:
        workspace = await new_workspace(setup)
        await setup.commit()

    async def write(count: int) -> None:
        async with AsyncSession(engine, expire_on_commit=False) as own:
            for _ in range(count):
                await record(own, [added(workspace, uuid.uuid4())])
                await own.commit()

    await asyncio.gather(write(50), write(50))

    async with AsyncSession(engine) as reader:
        entries = list(await reader.scalars(select(HistoryEntry).order_by(HistoryEntry.number)))
        assert [e.number for e in entries] == list(range(1, 101))
        assert await reader.scalar(select(func.count()).select_from(HistorySeries)) == 1
        check_series((await people.me(reader)).person_id, entries, {})
    await engine.dispose()
