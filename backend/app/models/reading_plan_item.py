import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, Text
from sqlalchemy import text as sql_text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ReadingPlanItem(Base):
    """One line of the pass-2 reading plan (M81 §5.1): a background assumption the paper relies on, or a question the
    reader keeps. Written by app.core.papers.background and app.core.papers.reading_plan only."""

    __tablename__ = "reading_plan_items"
    __table_args__ = (Index("reading_plan_items_paper_kind_idx", "paper_id", "kind"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=sql_text("gen_random_uuid()"))
    paper_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)  # background | question
    text: Mapped[str] = mapped_column(Text)
    # The reference a background line points at; a deleted reference leaves the line with no source.
    ref_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("external_refs.id", ondelete="SET NULL"))
    provenance: Mapped[str] = mapped_column(Text)  # human | llm | llm_edited
    state: Mapped[str] = mapped_column(Text, server_default=sql_text("'kept'"))  # suggested | kept
    mark: Mapped[str | None] = mapped_column(Text)  # known | look_up | skip
    done_at: Mapped[datetime | None]
    output_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("llm_outputs.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(server_default=sql_text("now()"))
