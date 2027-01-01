"""Notes on a box drawn round a figure (M-figure): the box anchors the note, its caption is the quote. Kept apart from
notes.py, which is at the size cap; its public name is still reachable as notes.create_figure_note."""

import asyncio
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.notes.notes import Anchor, NoteView, Rect, create_human_note
from app.core.papers.papers import get_paper, get_paper_file
from app.domain.constants import DEFAULT_COLOR
from app.domain.errors import InvalidInput, NotFound
from app.domain.table_grid import caption_name
from app.providers.extraction import read_region


async def create_figure_note(
    session: AsyncSession, paper_id: uuid.UUID, page: int, region: Rect, body: str, color: str = DEFAULT_COLOR
) -> NoteView:
    """A note on a box drawn round a figure, quoting the figure's caption. Raises InvalidInput("no_pdf") for a paper
    saved without a PDF."""
    paper = await get_paper(session, paper_id)
    if paper.file_path is None:
        raise InvalidInput("no_pdf")
    if page < 1 or (paper.page_count is not None and page > paper.page_count):
        raise InvalidInput(f"page {page} is outside 1..{paper.page_count}")
    if not (region[0] < region[2] and region[1] < region[3]):
        raise InvalidInput("a region needs x0 < x1 and y0 < y1")
    quote = None
    try:
        path = await get_paper_file(session, paper_id)
        text = await asyncio.to_thread(read_region, path, page, region)
        quote = caption_name(text.blocks, region, label="figure")
    except NotFound:
        pass  # the file is not on this machine: the box alone anchors the note
    # ponytail: the fallback quote is PaperLab's words, and shows only with no caption within CAPTION_GAP.
    anchor = Anchor(paper_id, page, [region], quote or f"Figure on p. {page}")
    return await create_human_note(session, body, anchor, color, kind="figure")
