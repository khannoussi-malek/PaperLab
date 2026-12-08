"""The typed-links draft (M83 §2): which papers can be compared, the passages sent, keeping a line as a typed link,
and dropping one."""

import pytest
from sqlalchemy import insert
from test_five_cs_draft import add_mark

from app.core.papers import links_draft, paper_links
from app.core.workspaces.graph import library_graph
from app.domain.errors import Conflict, InvalidInput, NotFound
from app.models import Chunk, LLMOutput, Paper, PaperLink, Provenance, Workspace, workspace_papers
from app.providers.llm_fake import FakeLLM, fake_links_quotes

pytestmark = pytest.mark.anyio

A_TEXTS = [
    "Our gated memory bank keeps recall stable across very long documents of many pages.",
    "We train every model for a single day on eight graphics cards in total.",
]
B_TEXTS = [
    "Training runs on a cluster of machines that share one large storage pool.",
    "A recurrent reader loses recall steadily as documents grow beyond a few pages.",
]


async def add_paper(session, title, texts, status="ready") -> tuple[Paper, list[Chunk]]:
    paper = Paper(title=title, file_path="/nonexistent.pdf", status=status)
    session.add(paper)
    await session.flush()
    chunks = [
        Chunk(paper_id=paper.id, ordinal=i, page=i + 1, bbox=[[72, 100, 540, 120]], text=text, embed_model="test",
              strategy_ver=1)
        for i, text in enumerate(texts)
    ]  # fmt: skip
    session.add_all(chunks)
    await session.commit()
    return paper, chunks


async def share_workspace(session, *papers, name="Shared"):
    workspace = Workspace(name=name)
    session.add(workspace)
    await session.flush()
    await session.execute(insert(workspace_papers), [{"workspace_id": workspace.id, "paper_id": p.id} for p in papers])
    await session.commit()


async def two_papers(session):
    a, a_chunks = await add_paper(session, "Memory paper", A_TEXTS)
    b, b_chunks = await add_paper(session, "Reader paper", B_TEXTS)
    await share_workspace(session, a, b)
    return a, b, a_chunks, b_chunks


async def compare(session, a, b):
    """Prepares, runs the fake model and saves the draft; returns (output id, the streamed tokens)."""
    prep = await links_draft.prepare_links(session, a.id, b.id)
    lines = links_draft.LinkLines(FakeLLM(), prep)
    tokens = [token async for token in lines.stream(prep.prepared.system, prep.prepared.prompt)]
    return await links_draft.save_links(session, prep, lines, "fake", "Fake"), tokens


async def test_candidates_are_linked_papers_first_then_shared_workspace_ready_only(session):
    a, b, _, _ = await two_papers(session)
    linked, _ = await add_paper(session, "Linked paper", ["x"])
    busy, _ = await add_paper(session, "Busy paper", ["x"], status="embedding")
    await add_paper(session, "Unrelated paper", ["x"])
    await share_workspace(session, a, busy, name="Other")
    await paper_links.create(session, linked.id, a.id, "builds on")

    found = await links_draft.candidates(session, a.id)

    assert [(c.title, c.linked) for c in found] == [("Linked paper", True), ("Reader paper", False)]


async def test_prepare_sends_the_marked_passages_first_and_the_other_papers_closest(session):
    a, a_chunks = await add_paper(session, "Memory paper", [f"Filler passage number {i}." for i in range(8)])
    b, b_chunks = await add_paper(session, "Reader paper", B_TEXTS)
    await add_mark(session, a, a_chunks[7], "Filler passage number 7.")

    prep = await links_draft.prepare_links(session, a.id, b.id)

    assert [cid for cid, _ in prep.a_chunks] == [c.id for c in a_chunks[:5]] + [a_chunks[7].id]
    assert [cid for cid, _ in prep.b_chunks] == [c.id for c in b_chunks]
    assert "[A6] (p.8) Filler passage number 7." in prep.prepared.prompt


async def test_prepare_refuses_the_same_paper_and_a_paper_not_ready(session):
    a, _, _, _ = await two_papers(session)
    busy, _ = await add_paper(session, "Busy paper", ["x"], status="embedding")
    with pytest.raises(InvalidInput, match="same_paper"):
        await links_draft.prepare_links(session, a.id, a.id)
    with pytest.raises(Conflict, match="paper_not_ready"):
        await links_draft.prepare_links(session, a.id, busy.id)


async def test_a_run_streams_the_kept_line_and_the_raw_reply_stays_on_the_server(session):
    a, b, _, _ = await two_papers(session)
    qa, qb = fake_links_quotes(A_TEXTS[0]), fake_links_quotes(B_TEXTS[0])

    output_id, tokens = await compare(session, a, b)

    assert tokens == [f'Agrees: both papers stand on the same ground | A: "{qa}" [A1] | B: "{qb}" [B1]\n']
    output = await session.get(LLMOutput, output_id)
    assert "Contradicts: a link with no quotes" in output.content
    assert output.check_result["dropped"] == 1
    view = await links_draft.latest_links(session, a.id)
    assert (view.other_id, view.other_title) == (b.id, "Reader paper")
    assert [(line.kind, line.a_quote, line.b_quote, line.state) for line in view.lines] == [
        ("agrees", qa, qb, "offered")
    ]


async def test_keep_creates_a_typed_link_from_this_paper(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)

    link = await links_draft.keep_link(session, a.id, output_id, 0)

    assert (link.from_paper, link.to_paper, link.kind, link.provenance) == (a.id, b.id, "agrees", Provenance.LLM)
    assert (link.label, link.source_id) == ("both papers stand on the same ground", output_id)
    assert (link.from_quote, link.to_quote) == (fake_links_quotes(A_TEXTS[0]), fake_links_quotes(B_TEXTS[0]))
    view = await links_draft.latest_links(session, a.id)
    assert (view.lines[0].state, view.lines[0].link_id) == ("kept", link.id)
    typed = await links_draft.typed_links(session, b.id)
    assert [(t.kind, t.other_title, t.this_quote) for t in typed] == [
        ("agrees", "Memory paper", fake_links_quotes(B_TEXTS[0]))
    ]
    assert (await links_draft.keep_link(session, a.id, output_id, 0)).id == link.id  # keeping again: the same link


async def test_keep_fills_the_owners_link_and_swaps_quotes_when_it_runs_the_other_way(session):
    a, b, _, _ = await two_papers(session)
    drawn = await paper_links.create(session, b.id, a.id, "builds on")
    output_id, _ = await compare(session, a, b)

    link = await links_draft.keep_link(session, a.id, output_id, 0)

    assert (link.id, link.label, link.kind, link.provenance) == (drawn.id, "builds on", "agrees", Provenance.HUMAN)
    assert (link.from_quote, link.to_quote) == (fake_links_quotes(B_TEXTS[0]), fake_links_quotes(A_TEXTS[0]))


async def test_a_second_keep_on_a_typed_pair_is_link_exists(session):
    a, b, _, _ = await two_papers(session)
    first, _ = await compare(session, a, b)
    second, _ = await compare(session, a, b)
    await links_draft.keep_link(session, a.id, first, 0)
    with pytest.raises(Conflict, match="link_exists"):
        await links_draft.keep_link(session, a.id, second, 0)


async def test_a_deleted_link_offers_its_line_again(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)
    link = await links_draft.keep_link(session, a.id, output_id, 0)
    await paper_links.remove(session, link.id)

    assert (await links_draft.latest_links(session, a.id)).lines[0].state == "offered"
    again = await links_draft.keep_link(session, a.id, output_id, 0)
    assert again.id != link.id


class TwoLinesLLM:
    """A model that offers two good links between the papers' first passages."""

    model, connection_name, host = "two-lines", None, None

    async def stream(self, system, prompt):
        qa, qb = fake_links_quotes(A_TEXTS[0]), fake_links_quotes(B_TEXTS[0])
        for kind in ("Agrees", "Extends"):
            yield f'{kind}: a {kind.lower()} link | A: "{qa}" [A1] | B: "{qb}" [B1]\n'


async def test_two_lines_of_one_draft_make_one_link_and_the_second_keep_is_link_exists(session):
    a, b, _, _ = await two_papers(session)
    prep = await links_draft.prepare_links(session, a.id, b.id)
    lines = links_draft.LinkLines(TwoLinesLLM(), prep)
    async for _ in lines.stream(prep.prepared.system, prep.prepared.prompt):
        pass
    output_id = await links_draft.save_links(session, prep, lines, "two-lines", None)

    await links_draft.keep_link(session, a.id, output_id, 0)
    with pytest.raises(Conflict, match="link_exists"):
        await links_draft.keep_link(session, a.id, output_id, 1)
    assert [line.state for line in (await links_draft.latest_links(session, a.id)).lines] == ["kept", "offered"]


async def test_a_link_made_untyped_again_offers_its_line_again_and_keeping_it_retypes_the_link(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)
    link = await links_draft.keep_link(session, a.id, output_id, 0)
    await paper_links.set_kind(session, link.id, None)

    assert (await links_draft.latest_links(session, a.id)).lines[0].state == "offered"
    again = await links_draft.keep_link(session, a.id, output_id, 0)
    assert (again.id, again.kind) == (link.id, "agrees")


async def test_keep_is_not_found_when_the_other_paper_was_deleted(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)
    await session.delete(b)
    await session.commit()
    with pytest.raises(NotFound):
        await links_draft.keep_link(session, a.id, output_id, 0)


async def test_keep_refuses_when_the_other_paper_is_no_longer_ready(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)
    b.status = "embedding"
    await session.commit()
    with pytest.raises(Conflict, match="paper_not_ready"):
        await links_draft.keep_link(session, a.id, output_id, 0)


async def test_drop_hides_a_line_and_a_kept_line_cannot_be_dropped(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)
    await links_draft.drop_link(session, a.id, output_id, 0)
    assert (await links_draft.latest_links(session, a.id)).lines[0].state == "dropped"

    await links_draft.keep_link(session, a.id, output_id, 0)  # a stale tab's keep wins over the drop
    assert (await links_draft.latest_links(session, a.id)).lines[0].state == "kept"
    with pytest.raises(Conflict, match="line_kept"):
        await links_draft.drop_link(session, a.id, output_id, 0)


async def test_an_edit_that_changes_nothing_leaves_a_kept_link_as_the_model_made_it(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)
    link = await links_draft.keep_link(session, a.id, output_id, 0)
    await paper_links.set_kind(session, link.id, "agrees")
    await paper_links.set_label(session, link.id, link.label)
    assert (await session.get(PaperLink, link.id)).provenance == Provenance.LLM


async def test_editing_a_kept_link_marks_it_edited_and_the_graph_carries_its_kind(session):
    a, b, _, _ = await two_papers(session)
    output_id, _ = await compare(session, a, b)
    link = await links_draft.keep_link(session, a.id, output_id, 0)

    await paper_links.set_kind(session, link.id, "extends")
    edited = await session.get(PaperLink, link.id)
    assert (edited.kind, edited.provenance) == ("extends", Provenance.LLM_EDITED)
    with pytest.raises(InvalidInput):
        await paper_links.set_kind(session, link.id, "refutes")
    graph = await library_graph(session)
    assert [(link.label, link.relation) for link in graph.links if link.kind == "manual"] == [
        ("both papers stand on the same ground", "extends")
    ]
