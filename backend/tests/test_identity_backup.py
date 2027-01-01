"""Backing up an ID and restoring it in another library (M42.1). Each library here is a real database of its own: a
restore changes who the local person is."""

import base64
import json
import uuid
from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from test_invariants import alembic
from test_profile_api import picture

from app.core.history import keys, people
from app.core.history.record import Change, check_series, record
from app.db import get_session
from app.main import create_app
from app.models import HistoryEntry, HistorySeries, Person, PersonKeys, Workspace

pytestmark = pytest.mark.anyio
PASSPHRASE = "correct horse battery"


@pytest.fixture
async def library(scratch_url):
    """A new library: an HTTP client on it, and a way to open a session."""
    alembic(scratch_url.render_as_string(hide_password=False), "upgrade", "head")
    engine = create_async_engine(scratch_url)

    async def sessions():
        async with AsyncSession(engine, expire_on_commit=False) as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = sessions
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http, asynccontextmanager(sessions)
    await engine.dispose()


async def restore(http, data: bytes, passphrase: str = PASSPHRASE):
    files = {"file": ("me.paperlab-id", data)}
    return await http.post("/api/profile/restore", files=files, data={"passphrase": passphrase})


@pytest.fixture
def no_lock(monkeypatch):
    """Without the passphrase step, which takes about a second each time on purpose. The first test and the
    wrong-passphrase test keep the real one."""
    monkeypatch.setattr(keys, "lock", lambda data, passphrase: data)
    monkeypatch.setattr(keys, "unlock", lambda data, passphrase: data)


def backup_of(person: keys.Keys, **changed) -> bytes:
    """A backup made in another library."""
    content = {
        "format": "paperlab-id", "version": 1, "signing": base64.b64encode(person.signing).decode(),
        "receiving": person.receiving, "photo": base64.b64encode(picture(300, 300)).decode(),
        "profile": {"name": "Malek", "affiliation": None, "field": "SE", "orcid": None, "card_style": "first_page"},
        **changed,
    }  # fmt: skip
    return keys.lock(json.dumps(content).encode(), PASSPHRASE)


async def add_entry(open_session, workspace_id: uuid.UUID) -> None:
    async with open_session() as session:
        await record(session, [Change("paper.added", {}, workspace_id=workspace_id, paper_id=uuid.uuid4())])
        await session.commit()


async def test_a_backup_is_a_locked_file_that_restores_the_same_profile(library):
    http, _ = library
    await http.patch("/api/profile", json={"name": "Malek", "card_style": "reading_pattern"})
    before = (await http.put("/api/profile/photo", files={"file": ("me.png", picture(300, 300))})).json()
    response = await http.post("/api/profile/backup", json={"passphrase": PASSPHRASE})
    assert f'filename="paperlab-id-{before["short_id"]}.paperlab-id"' in response.headers["content-disposition"]
    assert b"Malek" not in response.content and b"AGE-SECRET-KEY" not in response.content

    await http.patch("/api/profile", json={"name": "Someone else"})
    await http.delete("/api/profile/photo")
    restored = (await restore(http, response.content)).json()
    assert {**restored, "updated_at": None} == {**before, "updated_at": None}


async def test_a_restored_id_signs_what_comes_next_and_the_old_history_stays_mine(library, no_lock):
    http, open_session = library
    laptop = keys.generate()
    async with open_session() as session:
        workspace = Workspace(name="SLR")
        session.add(workspace)
        await session.commit()
        old_id = (await people.me(session)).person_id
    await add_entry(open_session, workspace.id)

    restored = (await restore(http, backup_of(laptop))).json()
    assert (restored["person_id"], restored["name"], restored["has_photo"]) == (laptop.person_id, "Malek", True)
    await add_entry(open_session, workspace.id)

    async with open_session() as session:
        me = await people.me(session)
        rows = await session.execute(
            select(Person, HistoryEntry)
            .join(HistorySeries, HistorySeries.person == Person.id)
            .join(HistoryEntry, HistoryEntry.series_id == HistorySeries.id)
            .order_by(HistoryEntry.created_at)
        )
        (before, first), (after, second) = rows.tuples().all()
        assert (before.person_id, after.person_id) == (old_id, laptop.person_id)
        assert people.is_me(before, me) and people.is_me(after, me)
        assert not people.is_me(Person(id=uuid.uuid4(), person_id="a colleague"), me)
        check_series(old_id, [first], {})
        check_series(laptop.person_id, [second], {})
        old_keys = await session.get_one(PersonKeys, before.id)
        old_backup = backup_of(keys.Keys(old_keys.signing, old_keys.receiving))

    # And back again: still one local person, and the old series goes on.
    assert (await restore(http, old_backup)).json()["person_id"] == old_id
    await add_entry(open_session, workspace.id)
    async with open_session() as session:
        query = select(HistoryEntry).join(HistorySeries).join(Person).where(Person.person_id == old_id)
        entries = list(await session.scalars(query.order_by(HistoryEntry.number)))
        assert len(entries) == 2
        check_series(old_id, entries, {})


async def nothing_changed(http, open_session, before: dict) -> None:
    assert (await http.get("/api/profile")).json() == before
    async with open_session() as session:
        assert len(list(await session.scalars(select(Person)))) == 1


async def test_a_wrong_passphrase_or_file_changes_nothing(library):
    http, open_session = library
    before = (await http.patch("/api/profile", json={"name": "Me"})).json()
    good = backup_of(keys.generate())
    cases = [(good, "wrong passphrase"), (b"%PDF-1.7 a paper", PASSPHRASE), (b"", PASSPHRASE), (good[:-9], PASSPHRASE)]
    for data, passphrase in cases:
        response = await restore(http, data, passphrase)
        assert (response.status_code, response.json()) == (422, {"detail": "backup_not_opened"})
    await nothing_changed(http, open_session, before)


async def test_a_file_that_opens_but_holds_no_backup_changes_nothing(library, no_lock):
    http, open_session = library
    before = (await http.patch("/api/profile", json={"name": "Me"})).json()
    other = keys.generate()
    bad_profile = {"name": "x", "affiliation": None, "field": None, "orcid": "1234", "card_style": "neon"}
    cases = [
        b"0" * 300_000, b'{"some": "json"}', b"\xff\xfe", backup_of(other, version=2), backup_of(other, signing="AAAA"),
        backup_of(other, receiving="AGE-SECRET-KEY-1X"), backup_of(other, photo="AAAA"),
        backup_of(other, profile={"name": "x", "is_self": "no"}), backup_of(other, profile=bad_profile),
    ]  # fmt: skip
    for data in cases:
        response = await restore(http, data)
        assert (response.status_code, response.json()) == (422, {"detail": "backup_not_valid"}), data[:200]
    await nothing_changed(http, open_session, before)


async def test_a_short_passphrase_is_refused_without_echoing_it(client):
    for body in ({"passphrase": "hunter2-ab"}, {"passphrase": ["hunter2-ab"]}, {"pass": "hunter2-ab"}):
        response = await client.post("/api/profile/backup", json=body)
        assert response.status_code == 422 and "hunter2" not in response.text
