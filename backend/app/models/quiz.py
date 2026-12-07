import uuid
from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Index, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class SectionRead(Base):
    """A section the reader ticked as read (M80 D293). Keyed by the section's first chunk.

    Only app.core.papers.section_reads writes it.
    """

    __tablename__ = "section_reads"

    paper_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"), primary_key=True)
    chunk_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chunks.id", ondelete="CASCADE"), primary_key=True)
    read_at: Mapped[datetime] = mapped_column(server_default=text("now()"))


class QuizRound(Base):
    """One question of the quiz, and the reader's answer and check (M80 §7)."""

    __tablename__ = "quiz_rounds"
    __table_args__ = (Index("quiz_rounds_section_idx", "paper_id", "section_chunk_id", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, server_default=text("gen_random_uuid()"))
    paper_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"))
    section_chunk_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("chunks.id", ondelete="CASCADE"))
    step: Mapped[str] = mapped_column(Text)
    # The section was cut to the quiz budget: its first part only (§4).
    cut: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("llm_outputs.id", ondelete="CASCADE"))
    answer: Mapped[str | None] = mapped_column(Text)
    answered_at: Mapped[datetime | None]
    check_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("llm_outputs.id", ondelete="SET NULL"))
    note_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("notes.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(server_default=text("now()"))
