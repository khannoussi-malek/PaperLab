"""Who you are, and the permanent signed record of what changed (M42.1).

A person has one series of entries per workspace, and one without a workspace for their notes. Entries are never
updated or deleted one by one; only a note's words, kept beside the entry in `history_texts`, can be erased.
"""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, LargeBinary, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

_NOW = text("now()")
_UUID = text("gen_random_uuid()")


class Person(Base):
    __tablename__ = "persons"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=_UUID)
    person_id: Mapped[str] = mapped_column(Text, unique=True)  # the full ID (domain/person_id.py)
    name: Mapped[str | None] = mapped_column(Text, default=None)
    affiliation: Mapped[str | None] = mapped_column(Text, default=None)
    field: Mapped[str | None] = mapped_column(Text, default=None)
    orcid: Mapped[str | None] = mapped_column(Text, default=None)
    photo: Mapped[bytes | None] = mapped_column(LargeBinary, default=None, deferred=True)  # a JPEG, core/history/photo
    card_style: Mapped[str] = mapped_column(Text, server_default=text("'index_card'"))  # CHECK in 0095
    is_self: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))  # at most one row (0095)
    # Set on this library's former identity when another ID is restored here: its entries are still the owner's.
    replaced_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("persons.id"), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class PersonKeys(Base):
    """Private keys: never in a response, a log line or a package (core/history/keys.py)."""

    __tablename__ = "person_keys"

    person: Mapped[uuid.UUID] = mapped_column(ForeignKey("persons.id", ondelete="CASCADE"), primary_key=True)
    signing: Mapped[bytes] = mapped_column(LargeBinary)
    receiving: Mapped[str] = mapped_column(Text)


class HistorySeries(Base):
    __tablename__ = "history_series"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=_UUID)
    person: Mapped[uuid.UUID] = mapped_column(ForeignKey("persons.id"))
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    last_number: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    last_hash: Mapped[bytes | None] = mapped_column(LargeBinary, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_NOW)


class HistoryEntry(Base):
    """`signed` is the exact text that was signed; the columns after `signature` only repeat parts of it for searching.
    Their ids have no foreign keys: deleting a paper must not touch the record."""

    __tablename__ = "history_entries"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    series_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("history_series.id", ondelete="CASCADE"))
    number: Mapped[int] = mapped_column(Integer)
    signed: Mapped[str] = mapped_column(Text)
    hash: Mapped[bytes] = mapped_column(LargeBinary)
    signature: Mapped[bytes] = mapped_column(LargeBinary)
    kind: Mapped[str] = mapped_column(Text)
    workspace_id: Mapped[uuid.UUID | None]
    paper_id: Mapped[uuid.UUID | None]
    hit_id: Mapped[uuid.UUID | None]
    note_id: Mapped[uuid.UUID | None]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class HistoryText(Base):
    """A note's words at one entry. Deleting the row erases them; the entry keeps only a salted hash."""

    __tablename__ = "history_texts"

    entry_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("history_entries.id", ondelete="CASCADE"), primary_key=True
    )
    salt: Mapped[bytes] = mapped_column(LargeBinary)
    text: Mapped[str] = mapped_column(Text)
