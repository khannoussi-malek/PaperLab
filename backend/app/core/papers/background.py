"""What this paper assumes (M81 §3): the pass-2 background run. It reads the paper's opening and its cited references,
streams the kept lines of the model's reply, and saves them as reading-plan items. Only this module writes the
background and question items the model suggests."""

import uuid
from dataclasses import dataclass, field

from sqlalchemy import and_, delete, func, not_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chat.chat import Prepared, chunk_sources, cut_to_budget
from app.core.chat.chat_context import format_context
from app.core.papers import sections
from app.core.papers.background_rules import BackgroundFilter, ParsedItem, ref_label
from app.core.papers.papers import get_paper
from app.core.platform import prompts
from app.domain.errors import Conflict
from app.models import Chunk, ExternalRef, LLMOutput, PaperStatus, ReadingPlanItem
from app.models.references import paper_references
from app.providers.base import LLM

PROMPT_VERSION = 2
OUTPUT_KIND = "background"
SYSTEM_PROMPT, PROMPT_TEMPLATE = prompts.load("background", PROMPT_VERSION).split("\n<!-- prompt -->\n")
MAX_REFS = 80
NO_REFS = "(no reference list available)"
OPENING_ROLES = ("abstract", "intro", "related")
FALLBACK_SECTIONS = 3


@dataclass(frozen=True)
class PreparedBackground:
    prepared: Prepared
    paper_id: uuid.UUID
    ref_ids: list[uuid.UUID]  # ref_ids[k - 1] is labelled ref_label(k)
    passages: list[str]


def _replaceable():
    """What a re-run replaces: the model's suggested questions and its unmarked, unticked background lines."""
    return and_(
        ReadingPlanItem.provenance == "llm",
        or_(
            and_(ReadingPlanItem.kind == "question", ReadingPlanItem.state == "suggested"),
            and_(
                ReadingPlanItem.kind == "background", ReadingPlanItem.mark.is_(None), ReadingPlanItem.done_at.is_(None)
            ),
        ),
    )


async def _refs(session: AsyncSession, paper_id: uuid.UUID) -> list[ExternalRef]:
    """The paper's cited references in position order, at most MAX_REFS."""
    query = (
        select(ExternalRef)
        .join(paper_references, paper_references.c.ref_id == ExternalRef.id)
        .where(paper_references.c.paper_id == paper_id, paper_references.c.direction == "cites")
        .order_by(paper_references.c.position)
        .limit(MAX_REFS)
    )
    return list((await session.scalars(query)).all())


def _ref_line(k: int, ref: ExternalRef) -> str:
    author = ref.authors[0] if ref.authors else "unknown author"
    return f"[{ref_label(k)}] {ref.title} ({author}, {ref.year or 'n.d.'})"


async def _passage_chunks(session: AsyncSession, paper_id: uuid.UUID):
    """The opening sections' chunks in reading order: abstract, intro, related and the first method section. A paper
    with none of those roles uses its first few non-back sections; a paper with no sections uses all its chunks."""
    found = [s for s in await sections.paper_sections(session, paper_id) if s.role != "back"]
    if not found:
        return await chunk_sources(session, Chunk.paper_id == paper_id)
    opening = [s for s in found if s.role in OPENING_ROLES]
    first_method = next((s for s in found if s.role == "method"), None)
    if first_method is not None:
        opening.append(first_method)
    chosen = sorted(opening, key=found.index) or found[:FALLBACK_SECTIONS]
    return await chunk_sources(session, Chunk.id.in_([cid for s in chosen for cid in s.chunk_ids]))


async def prepare_background(session: AsyncSession, paper_id: uuid.UUID) -> PreparedBackground:
    """The prompt's passages and reference list, for the paper's background run. Raises NotFound; Conflict
    (needs_full_text | paper_not_ready)."""
    paper = await get_paper(session, paper_id)
    if not paper.has_pdf:
        raise Conflict("needs_full_text")
    if paper.status != PaperStatus.READY:
        raise Conflict("paper_not_ready")
    refs = await _refs(session, paper_id)
    listed = "\n".join(_ref_line(k, ref) for k, ref in enumerate(refs, start=1)) or NO_REFS
    passages = cut_to_budget(await _passage_chunks(session, paper_id))
    prompt = PROMPT_TEMPLATE.format(title=paper.title, refs=listed, context=format_context(paper, passages))
    prepared = Prepared(
        sources=passages, system=SYSTEM_PROMPT, prompt=prompt, whole_paper=False, prompt_version=PROMPT_VERSION
    )
    return PreparedBackground(prepared, paper_id, [ref.id for ref in refs], [c.text for c in passages])


def _line(item: ParsedItem) -> str:
    if item.kind == "question":
        return f"Ask: {item.text}"
    pointer = "(no source)" if item.ref is None else f"[{ref_label(item.ref)}]"
    return f"Assumes: {item.text} {pointer}"


@dataclass
class BackgroundLines:
    """An LLM whose stream yields only the lines that survive the background rules, rewritten in the canonical form,
    so the raw reply stays on the server (D118)."""

    llm: LLM
    prepared: PreparedBackground
    existing: list[str]
    raw: str = field(default="", init=False)

    def __post_init__(self):
        self.model, self.connection_name, self.host = self.llm.model, self.llm.connection_name, self.llm.host
        self.filter = BackgroundFilter(len(self.prepared.ref_ids), self.prepared.passages, self.existing)

    async def stream(self, system: str, prompt: str):
        buffer = ""
        async for token in self.llm.stream(system, prompt):
            self.raw += token
            buffer += token
            *done, buffer = buffer.split("\n")
            for raw_line in done:
                if item := self.filter.feed(raw_line):
                    yield f"{_line(item)}\n"
        if item := self.filter.feed(buffer):
            yield f"{_line(item)}\n"


async def existing_texts(session: AsyncSession, paper_id: uuid.UUID) -> list[str]:
    """The texts of the items a re-run keeps: everything _replaceable doesn't name."""
    query = select(ReadingPlanItem.text).where(ReadingPlanItem.paper_id == paper_id, not_(_replaceable()))
    return list((await session.scalars(query)).all())


def _item(paper_id: uuid.UUID, output_id: uuid.UUID, ref_ids: list[uuid.UUID], item: ParsedItem) -> ReadingPlanItem:
    if item.kind == "question":
        return ReadingPlanItem(
            paper_id=paper_id, kind="question", text=item.text, state="suggested", provenance="llm",
            output_id=output_id, created_at=func.clock_timestamp(),
        )  # fmt: skip
    ref_id = ref_ids[item.ref - 1] if item.ref is not None else None
    return ReadingPlanItem(
        paper_id=paper_id, kind="background", text=item.text, ref_id=ref_id, state="kept", provenance="llm",
        output_id=output_id, created_at=func.clock_timestamp(),  # per row: the list keeps the reply's order
    )  # fmt: skip


async def save_background(
    session: AsyncSession, prep: PreparedBackground, lines: BackgroundLines, model: str, connection_name: str | None
) -> uuid.UUID:
    """Replaces the paper's replaceable items with the kept lines of the reply, as one llm_outputs row, in one commit.
    Returns the output's id."""
    await session.execute(delete(ReadingPlanItem).where(ReadingPlanItem.paper_id == prep.paper_id, _replaceable()))
    output_id = uuid.uuid4()
    filter_ = lines.filter
    output = LLMOutput(
        id=output_id, paper_id=prep.paper_id, kind=OUTPUT_KIND, content=lines.raw,
        source_chunks=[c.id for c in prep.prepared.sources], whole_paper=False, model=model,
        connection_name=connection_name, prompt_version=PROMPT_VERSION,
        check_result={"kept": len(filter_.items), "dropped": filter_.dropped, "refs": len(prep.ref_ids)},
    )  # fmt: skip
    session.add(output)
    await session.flush()
    session.add_all([_item(prep.paper_id, output_id, prep.ref_ids, item) for item in filter_.items])
    await session.commit()
    return output_id
