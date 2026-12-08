"""The typed-links draft (M83 §2): the model compares this paper with another of the reader's and offers up to three
typed links, each with one quote from each paper; the reader keeps or drops each line. A draft is an llm_outputs row
(kind links_draft); a kept line is the pair's paper_links row, typed. Only this module writes both."""

import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chat.chat import Prepared
from app.core.papers.link_rules import LinkFilter, LinkLine, link_label, pick_passages
from app.core.papers.papers import get_paper
from app.core.platform import prompts
from app.domain.errors import Conflict, InvalidInput, NotFound
from app.models import Chunk, LLMOutput, Paper, PaperLink, PaperMark, PaperStatus, Provenance, workspace_papers
from app.providers.base import LLM

PROMPT_VERSION = 1
OUTPUT_KIND = "links_draft"
MAX_PASSAGES = 6  # per paper
MAX_CANDIDATES = 20
SYSTEM_PROMPT, PROMPT_TEMPLATE = prompts.load("links", PROMPT_VERSION).split("\n<!-- prompt -->\n")
State = Literal["offered", "kept", "dropped"]


@dataclass(frozen=True)
class Candidate:
    id: uuid.UUID
    title: str
    year: int | None
    linked: bool


@dataclass(frozen=True)
class PreparedLinks:
    prepared: Prepared  # no sources: the passages are in the prompt
    paper_id: uuid.UUID
    other_id: uuid.UUID
    a_chunks: list[tuple[uuid.UUID, str]]  # a_chunks[k - 1] is [Ak], this paper's
    b_chunks: list[tuple[uuid.UUID, str]]  # b_chunks[k - 1] is [Bk], the other paper's


@dataclass(frozen=True)
class LinkLineView:
    index: int
    kind: str
    text: str
    a_quote: str  # this paper's
    b_quote: str  # the other paper's
    state: State
    link_id: uuid.UUID | None


@dataclass(frozen=True)
class LinksDraftView:
    output_id: uuid.UUID
    created_at: datetime
    other_id: uuid.UUID
    other_title: str | None  # None once the other paper is deleted
    lines: list[LinkLineView]


@dataclass(frozen=True)
class TypedLinkView:
    link_id: uuid.UUID
    kind: str
    label: str
    provenance: str
    other_id: uuid.UUID
    other_title: str
    this_quote: str | None
    other_quote: str | None


def _pair(a: uuid.UUID, b: uuid.UUID):
    return PaperLink.from_paper.in_((a, b)) & PaperLink.to_paper.in_((a, b))


async def candidates(session: AsyncSession, paper_id: uuid.UUID) -> list[Candidate]:
    """The papers this one can be compared with: linked ones first, then ones sharing a workspace, newest first;
    READY only. Raises NotFound."""
    await get_paper(session, paper_id)
    linked = select(case((PaperLink.from_paper == paper_id, PaperLink.to_paper), else_=PaperLink.from_paper)).where(
        or_(PaperLink.from_paper == paper_id, PaperLink.to_paper == paper_id)
    )
    own = select(workspace_papers.c.workspace_id).where(workspace_papers.c.paper_id == paper_id)
    shared = select(workspace_papers.c.paper_id).where(workspace_papers.c.workspace_id.in_(own))
    is_linked = Paper.id.in_(linked)
    query = (
        select(Paper.id, Paper.title, Paper.year, is_linked)
        .where(or_(is_linked, Paper.id.in_(shared)), Paper.id != paper_id, Paper.status == PaperStatus.READY)
        .order_by(is_linked.desc(), Paper.created_at.desc(), Paper.id)
        .limit(MAX_CANDIDATES)
    )
    return [Candidate(*row) for row in (await session.execute(query)).all()]


async def _ready(session: AsyncSession, paper_id: uuid.UUID) -> Paper:
    paper = await get_paper(session, paper_id)
    if paper.status != PaperStatus.READY:
        raise Conflict("paper_not_ready")
    return paper


def _passages(chunks: list[Chunk], letter: str) -> str:
    return "\n".join(f"[{letter}{k}] (p.{chunk.page}) {chunk.text}" for k, chunk in enumerate(chunks, start=1))


async def prepare_links(session: AsyncSession, paper_id: uuid.UUID, other_id: uuid.UUID) -> PreparedLinks:
    """This paper's marked passages (then its first ones) and the other paper's closest to them. Raises NotFound
    (either paper); InvalidInput(same_paper); Conflict(paper_not_ready) for either."""
    if paper_id == other_id:
        raise InvalidInput("same_paper")
    paper, other = await _ready(session, paper_id), await _ready(session, other_id)
    # ponytail: kept marks stand in for nuggets (a kept nugget rests on them); a hand-written nugget's anchors have no
    # chunk to map back to. Map anchor boxes to chunks if hand-written nuggets turn out to matter here.
    marked = select(PaperMark.chunk_id).where(PaperMark.paper_id == paper_id, PaperMark.state == "kept")
    own = select(Chunk).where(Chunk.paper_id == paper_id).order_by(Chunk.id.in_(marked).desc(), Chunk.ordinal)
    a = sorted(await session.scalars(own.limit(MAX_PASSAGES)), key=lambda chunk: chunk.ordinal)
    theirs = list(await session.scalars(select(Chunk).where(Chunk.paper_id == other_id).order_by(Chunk.ordinal)))
    picked = set(pick_passages([chunk.text for chunk in a], [(c.id, c.text) for c in theirs], MAX_PASSAGES))
    b = [chunk for chunk in theirs if chunk.id in picked]
    prompt = PROMPT_TEMPLATE.format(
        a_title=paper.title, a_passages=_passages(a, "A"), b_title=other.title, b_passages=_passages(b, "B")
    )
    prepared = Prepared(
        sources=[], system=SYSTEM_PROMPT, prompt=prompt, whole_paper=False, prompt_version=PROMPT_VERSION
    )
    return PreparedLinks(prepared, paper_id, other_id, [(c.id, c.text) for c in a], [(c.id, c.text) for c in b])


def _line(line: LinkLine) -> str:
    return (
        f'{line.kind.capitalize()}: {line.text} | A: "{line.a_quote}" [A{line.a_index + 1}]'
        f' | B: "{line.b_quote}" [B{line.b_index + 1}]'
    )


@dataclass
class LinkLines:
    """An LLM whose stream yields only the lines that survive the link rules, rewritten in the canonical form, so the
    raw reply stays on the server (D118)."""

    llm: LLM
    prep: PreparedLinks
    raw: str = field(default="", init=False)

    def __post_init__(self):
        self.model, self.connection_name, self.host = self.llm.model, self.llm.connection_name, self.llm.host
        self.filter = LinkFilter([t for _, t in self.prep.a_chunks], [t for _, t in self.prep.b_chunks])

    async def stream(self, system: str, prompt: str):
        buffer = ""
        async for token in self.llm.stream(system, prompt):
            self.raw += token
            buffer += token
            *done, buffer = buffer.split("\n")
            for raw_line in done:
                if line := self.filter.feed(raw_line):
                    yield f"{_line(line)}\n"
        if line := self.filter.feed(buffer):
            yield f"{_line(line)}\n"


async def save_links(
    session: AsyncSession, prep: PreparedLinks, lines: LinkLines, model: str, connection_name: str | None
) -> uuid.UUID:
    """Saves the draft's kept lines as one llm_outputs row, in one commit. Returns its id."""
    found = lines.filter.lines
    rows = [
        {"kind": line.kind, "text": line.text, "a_quote": line.a_quote, "b_quote": line.b_quote,
         "a_chunk": str(prep.a_chunks[line.a_index][0]), "b_chunk": str(prep.b_chunks[line.b_index][0])}
        for line in found
    ]  # fmt: skip
    output_id = uuid.uuid4()
    session.add(
        LLMOutput(
            id=output_id, paper_id=prep.paper_id, kind=OUTPUT_KIND, content=lines.raw,
            source_chunks=list(dict.fromkeys(uuid.UUID(row[key]) for row in rows for key in ("a_chunk", "b_chunk"))),
            whole_paper=False, model=model, connection_name=connection_name, prompt_version=PROMPT_VERSION,
            created_at=func.clock_timestamp(),  # now() is the transaction's start: two saves in one would tie
            check_result={
                "other_id": str(prep.other_id), "lines": rows, "dropped": lines.filter.dropped, "dropped_lines": [],
                "kept": {},  # line index → the link it became
            },
        )
    )  # fmt: skip
    await session.commit()
    return output_id


async def _kept(session: AsyncSession, output: LLMOutput) -> dict[int, uuid.UUID]:
    """Line index → link id, for the draft's kept lines whose link still exists and still came from this draft."""
    kept = {int(index): uuid.UUID(link_id) for index, link_id in output.check_result["kept"].items()}
    if not kept:
        return {}
    query = select(PaperLink.id).where(
        PaperLink.id.in_(kept.values()), PaperLink.source_id == output.id, PaperLink.kind.is_not(None)
    )  # a link made untyped again offers its line again
    live = set(await session.scalars(query))
    return {index: link_id for index, link_id in kept.items() if link_id in live}


async def latest_links(session: AsyncSession, paper_id: uuid.UUID) -> LinksDraftView | None:
    """The paper's newest links draft, or None. Raises NotFound."""
    await get_paper(session, paper_id)
    query = (
        select(LLMOutput)
        .where(LLMOutput.paper_id == paper_id, LLMOutput.kind == OUTPUT_KIND)
        .order_by(LLMOutput.created_at.desc(), LLMOutput.id)
        .limit(1)
    )
    output = await session.scalar(query)
    if output is None:
        return None
    result = output.check_result
    other_id = uuid.UUID(result["other_id"])
    kept, dropped = await _kept(session, output), set(result["dropped_lines"])
    views = [
        LinkLineView(
            index,
            line["kind"],
            line["text"],
            line["a_quote"],
            line["b_quote"],
            "kept" if index in kept else "dropped" if index in dropped else "offered",
            kept.get(index),
        )  # fmt: skip
        for index, line in enumerate(result["lines"])
    ]
    other_title = await session.scalar(select(Paper.title).where(Paper.id == other_id))
    return LinksDraftView(output.id, output.created_at, other_id, other_title, views)


async def _locked_line(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int):
    """The draft, locked (keeps and drops on one draft take turns), and its line. Raises NotFound(draft_not_found |
    line_not_found)."""
    query = select(LLMOutput).where(LLMOutput.id == output_id).with_for_update()
    output = await session.scalar(query.execution_options(populate_existing=True))
    if output is None or output.kind != OUTPUT_KIND or output.paper_id != paper_id:
        raise NotFound("draft_not_found")
    lines = output.check_result["lines"]
    if not 0 <= index < len(lines):
        raise NotFound("line_not_found")
    return output, lines[index]


async def keep_link(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int) -> PaperLink:
    """Line `index` of a draft as the pair's typed link: a new one, or the owner's untyped link filled in (its label
    stays). Keeping it again returns the same link; keeping a dropped line keeps it. Raises NotFound(draft_not_found |
    line_not_found, or the other paper); Gone (the other paper was merged); Conflict(paper_not_ready | link_exists)."""
    output, line = await _locked_line(session, paper_id, output_id, index)
    if index in (kept := await _kept(session, output)):
        return await session.get(PaperLink, kept[index])
    other_id = uuid.UUID(output.check_result["other_id"])
    await _ready(session, other_id)
    pair = select(PaperLink).where(_pair(paper_id, other_id)).with_for_update()
    link = await session.scalar(pair.execution_options(populate_existing=True))
    if link is not None and link.kind is not None:
        raise Conflict("link_exists")
    if link is None:
        link = PaperLink(
            from_paper=paper_id, to_paper=other_id, label=link_label(line["text"]), provenance=Provenance.LLM
        )
        session.add(link)
    swap = link.from_paper == other_id  # quotes follow the stored direction: from_quote is from from_paper
    link.kind, link.source_id = line["kind"], output.id
    link.from_quote, link.to_quote = (line["b_quote"], line["a_quote"]) if swap else (line["a_quote"], line["b_quote"])
    try:
        await session.flush()
    except IntegrityError:  # the pair was linked from another draft between the check and this insert
        await session.rollback()
        if await session.scalar(select(PaperLink.id).where(_pair(paper_id, other_id)).limit(1)) is None:
            raise  # some other failure: say what it was, not link_exists
        raise Conflict("link_exists") from None
    result = output.check_result
    output.check_result = {**result, "kept": {**result["kept"], str(index): str(link.id)}}  # a new dict for JSONB
    await session.commit()
    await session.refresh(link)
    return link


async def drop_link(session: AsyncSession, paper_id: uuid.UUID, output_id: uuid.UUID, index: int) -> None:
    """Hides line `index` of a draft for good. Raises NotFound(draft_not_found | line_not_found);
    Conflict(line_kept)."""
    output, _ = await _locked_line(session, paper_id, output_id, index)
    if index in await _kept(session, output):
        raise Conflict("line_kept")
    result = output.check_result
    output.check_result = {**result, "dropped_lines": sorted({*result["dropped_lines"], index})}
    await session.commit()


async def typed_links(session: AsyncSession, paper_id: uuid.UUID) -> list[TypedLinkView]:
    """This paper's typed links, newest first, each told from this paper's side. Raises NotFound."""
    await get_paper(session, paper_id)
    other_id = case((PaperLink.from_paper == paper_id, PaperLink.to_paper), else_=PaperLink.from_paper)
    query = (
        select(PaperLink, Paper.title)
        .join(Paper, Paper.id == other_id)
        .where(or_(PaperLink.from_paper == paper_id, PaperLink.to_paper == paper_id), PaperLink.kind.is_not(None))
        .order_by(PaperLink.updated_at.desc(), PaperLink.id)
    )
    views = []
    for link, title in (await session.execute(query)).all():
        mine = link.from_paper == paper_id
        views.append(TypedLinkView(
            link.id, link.kind, link.label, link.provenance, link.to_paper if mine else link.from_paper, title,
            link.from_quote if mine else link.to_quote, link.to_quote if mine else link.from_quote,
        ))  # fmt: skip
    return views
