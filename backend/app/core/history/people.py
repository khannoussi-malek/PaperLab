"""The person who uses this PaperLab, and their profile (M42.1). Call these through the module (`people.me`): tests give
each test its own person that way."""

import re
import unicodedata

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.history.keys import Keys
from app.domain.errors import InvalidInput
from app.models import Person, PersonKeys

CARD_STYLES = ("index_card", "reading_pattern", "first_page", "blueprint", "book_cover", "citation_graph")
MAX_LENGTH = {"name": 120, "affiliation": 160, "field": 120}
_ORCID = re.compile(r"(\d{4})-(\d{4})-(\d{4})-(\d{3}[\dX])")


async def me(session: AsyncSession) -> Person:
    """The local person; migration 0095 made them."""
    return (await session.scalars(select(Person).where(Person.is_self))).one()


async def my_keys(session: AsyncSession) -> Keys:
    row = await session.get_one(PersonKeys, (await me(session)).id)
    return Keys(row.signing, row.receiving)


def _plain(value: str) -> str | None:
    """One line without control characters (Postgres refuses some of them); None when nothing is left."""
    line = " ".join(value.split())
    return "".join(c for c in line if unicodedata.category(c) not in ("Cc", "Cs")).strip() or None


def _orcid(value: str) -> str:
    """An ORCID iD with a valid ISO 7064 check character; a pasted orcid.org link is fine."""
    orcid = value.removeprefix("https://orcid.org/").upper()
    if not _ORCID.fullmatch(orcid):
        raise InvalidInput("bad_orcid")
    *digits, check = orcid.replace("-", "")
    total = 0
    for digit in digits:
        total = (total + int(digit)) * 2
    if "0123456789X"[(12 - total % 11) % 11] != check:
        raise InvalidInput("bad_orcid")
    return orcid


def _checked(field: str, value: str | None) -> str | None:
    if field == "card_style":
        if value not in CARD_STYLES:
            raise InvalidInput("bad_card_style")
        return value
    if field not in (*MAX_LENGTH, "orcid"):
        raise InvalidInput("unknown_profile_field")
    plain = _plain(value) if value is not None else None
    if plain is None:
        return None
    if field == "orcid":
        return _orcid(plain)
    if len(plain) > MAX_LENGTH[field]:
        raise InvalidInput(f"{field}_too_long")
    return plain


def checked(changes: dict) -> dict:
    return {field: _checked(field, value) for field, value in changes.items()}


async def save(session: AsyncSession, person: Person, **values) -> None:
    """Writes these columns and the time of the change, and commits."""
    for field, value in values.items():
        setattr(person, field, value)
    person.updated_at = func.now()
    await session.commit()
    await session.refresh(person, ["updated_at"])


async def update_profile(session: AsyncSession, changes: dict) -> Person:
    """Changes only the fields given. One bad value changes nothing."""
    values = checked(changes)
    person = await me(session)
    await save(session, person, **values)
    return person


async def my_photo(session: AsyncSession) -> bytes | None:
    return await session.scalar(select(Person.photo).where(Person.id == (await me(session)).id))


async def set_photo(session: AsyncSession, jpeg: bytes | None) -> None:
    await save(session, await me(session), photo=jpeg)


def is_me(person: Person, me: Person) -> bool:
    """Whether a history entry by `person` is the owner's: also when they restored another ID here since."""
    return person.id == me.id or person.replaced_by is not None
