"""Request and response models for /api/profile (M42.1). The profile's own rules are checked in core.history.people."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr

CardStyle = Literal["index_card", "reading_pattern", "first_page", "blueprint", "book_cover", "citation_graph"]
# SecretStr keeps it out of reprs, tracebacks and logs; the validation handler never echoes what was sent.
NewPassphrase = Annotated[SecretStr, Field(min_length=12, max_length=200)]


class ProfileOut(BaseModel):
    """Only public facts: the private keys have no field here."""

    model_config = ConfigDict(from_attributes=True)

    person_id: str
    short_id: str
    name: str | None
    affiliation: str | None
    field: str | None
    orcid: str | None
    has_photo: bool
    card_style: CardStyle
    updated_at: datetime


class ProfileUpdate(BaseModel):
    """Only the fields sent change; null clears one."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    affiliation: str | None = None
    field: str | None = None
    orcid: str | None = None
    card_style: CardStyle = None  # not Optional: a sent null is a 422


class BackupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    passphrase: NewPassphrase
