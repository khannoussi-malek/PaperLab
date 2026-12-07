"""The reader's section read marks (M80 §2, D293). `set_read` is the only writer of section_reads."""

import uuid

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.papers import sections
from app.core.papers.papers import get_paper
from app.domain.errors import InvalidInput
from app.models import SectionRead


async def list_reads(session: AsyncSession, paper_id: uuid.UUID) -> set[uuid.UUID]:
    """The marked chunks that still start a section. A mark whose chunk no longer starts one (a merged or re-split
    section) is kept in the table but not listed. Raises NotFound."""
    found = await sections.paper_sections(session, paper_id)
    starts = {section.first_chunk_id for section in found}
    marked = set((await session.scalars(select(SectionRead.chunk_id).where(SectionRead.paper_id == paper_id))).all())
    return marked & starts


async def section_for(session: AsyncSession, paper_id: uuid.UUID, chunk_id: uuid.UUID) -> sections.Section:
    """The section that starts at this chunk. Raises InvalidInput: not_a_section_start, or back_matter. NotFound."""
    found = await sections.paper_sections(session, paper_id)
    section = next((s for s in found if s.first_chunk_id == chunk_id), None)
    if section is None:
        raise InvalidInput("not_a_section_start")
    if section.role == "back":
        raise InvalidInput("back_matter")
    return section


async def set_read(session: AsyncSession, paper_id: uuid.UUID, chunk_id: uuid.UUID, read: bool) -> None:
    """Ticks or unticks a section, idempotently. Ticking raises what section_for raises; unticking only needs the paper
    (NotFound), so a mark whose section later became back matter or merged can still be taken off. Commits."""
    if read:
        await section_for(session, paper_id, chunk_id)
        insert = pg_insert(SectionRead).values(paper_id=paper_id, chunk_id=chunk_id)
        await session.execute(insert.on_conflict_do_nothing(index_elements=["paper_id", "chunk_id"]))
    else:
        await get_paper(session, paper_id)
        mark = (SectionRead.paper_id == paper_id, SectionRead.chunk_id == chunk_id)
        await session.execute(delete(SectionRead).where(*mark))
    await session.commit()
