from datetime import datetime

from sqlalchemy import DateTime, SmallInteger, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class VenueRank(Base):
    """One venue name or conference acronym from the ranking lists (M91, core/search/venue_tier.py)."""

    __tablename__ = "venue_ranks"

    kind: Mapped[str] = mapped_column(Text, primary_key=True)  # "name" | "acronym"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    tier: Mapped[int] = mapped_column(SmallInteger)
    label: Mapped[str] = mapped_column(Text)
    refreshed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
