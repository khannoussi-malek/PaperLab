import uuid
from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Index, Integer, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class PaperMark(Base):
    """A sentence the pass-1 run suggested for one of the four categories (M81 §2.2). Dropped marks stay as rows,
    so a re-run doesn't suggest them again. Only app.core.papers.marks writes it."""

    __tablename__ = "paper_marks"
    __table_args__ = (Index("paper_marks_paper_state_idx", "paper_id", "state"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=text("gen_random_uuid()"))
    paper_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"))
    # The chunk holding the quote, and the section's first chunk (for grouping).
    chunk_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chunks.id", ondelete="CASCADE"))
    section_chunk_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chunks.id", ondelete="CASCADE"))
    category: Mapped[str] = mapped_column(Text)
    quote: Mapped[str] = mapped_column(Text)
    page: Mapped[int | None] = mapped_column(Integer)
    # Rects on the page: the quote's line rects when found, else its paragraph's.
    bbox: Mapped[list | None] = mapped_column(JSONB)
    state: Mapped[str] = mapped_column(Text, server_default=text("'suggested'"))
    # The reader changed the category.
    recoloured: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    output_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("llm_outputs.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
    decided_at: Mapped[datetime | None]
