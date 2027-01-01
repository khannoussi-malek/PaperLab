"""Backing up an ID to a locked file, and restoring one (M42.1).

The file holds the private keys and the profile, encrypted with a passphrase (the age format). It is the only way a
private key ever leaves the database.
"""

import asyncio
import base64
import json
from typing import Literal

import pyrage
from pydantic import Base64Bytes, BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history import keys, people, photo
from app.domain.errors import InvalidInput
from app.models import Person, PersonKeys

FORMAT = "paperlab-id"
VERSION = 1
MAX_BYTES = 200_000  # a 50 KB photo and a few hundred characters, with room to spare
PROFILE = ("name", "affiliation", "field", "orcid", "card_style")


class _Backup(BaseModel):
    format: Literal["paperlab-id"]
    version: Literal[1]
    signing: Base64Bytes
    receiving: str
    profile: dict[str, str | None]
    photo: Base64Bytes | None


async def create(session: AsyncSession, passphrase: str) -> bytes:
    me, mine = await people.me(session), await people.my_keys(session)
    picture = await people.my_photo(session)
    content = {
        "format": FORMAT,
        "version": VERSION,
        "signing": base64.b64encode(mine.signing).decode(),
        "receiving": mine.receiving,
        "profile": {field: getattr(me, field) for field in PROFILE},
        "photo": base64.b64encode(picture).decode() if picture else None,
    }
    # In a thread: the passphrase is stretched on purpose, which takes about a second.
    return await asyncio.to_thread(keys.lock, json.dumps(content).encode(), passphrase)


def _opened(data: bytes, passphrase: str) -> tuple[keys.Keys, str, dict, bytes | None]:
    """The keys, their ID, the checked profile and the photo. Nothing in an error quotes the file."""
    if len(data) > MAX_BYTES:
        raise InvalidInput("backup_not_valid")
    plain = keys.unlock(data, passphrase)
    try:
        backup = _Backup.model_validate_json(plain)
        restored = keys.Keys(backup.signing, backup.receiving)
        if set(backup.profile) != set(PROFILE):
            raise ValueError
        picture = photo.reencode(backup.photo) if backup.photo else None
        return restored, restored.person_id, people.checked(backup.profile), picture
    except (ValidationError, InvalidInput, ValueError, pyrage.IdentityError):
        raise InvalidInput("backup_not_valid") from None


async def restore(session: AsyncSession, data: bytes, passphrase: str) -> Person:
    """Makes the ID in the file the local one. The identity it replaces stays, with its keys, so its history still
    checks and still reads as the owner's."""
    restored, person_id, profile, picture = await asyncio.to_thread(_opened, data, passphrase)
    old = await session.get_one(Person, (await people.me(session)).id, with_for_update=True)
    new = await session.scalar(select(Person).where(Person.person_id == person_id))
    if new is None:
        new = Person(person_id=person_id)
        session.add(new)
        await session.flush()
        session.add(PersonKeys(person=new.id, signing=restored.signing, receiving=restored.receiving))
    elif await session.get(PersonKeys, new.id) is None:
        session.add(PersonKeys(person=new.id, signing=restored.signing, receiving=restored.receiving))
    if new.id != old.id:
        old.is_self, old.replaced_by = False, new.id
        await session.flush()  # first: only one person can be the local one
        new.is_self, new.replaced_by = True, None
    for field, value in profile.items():
        setattr(new, field, value)
    await people.save(session, new, photo=picture)
    return new
