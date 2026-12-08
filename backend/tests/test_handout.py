"""The one-page handout (M83 §4): what it holds, its caps, empty sections left out, and its file name."""

import uuid
from types import SimpleNamespace

import pytest
from test_links_draft import compare, two_papers
from test_open_problems import draft, with_nugget_and_assumption

from app.core.notes import handout, open_problems
from app.core.notes.notes import _link
from app.core.papers import links_draft
from app.core.papers.links_draft import TypedLinkView
from app.domain.errors import Conflict
from app.models import Note, NoteKind, Provenance

pytestmark = pytest.mark.anyio

PAPER = SimpleNamespace(id=uuid.uuid4(), title="Gated #memory", authors=["Ada Lovelace", "Alan Turing"], year=2024,
                        doi="10.1/x")  # fmt: skip


def test_the_handout_holds_each_section_with_its_page_and_link_and_leaves_empty_ones_out():
    nugget = handout.HandoutNote("Claim: recall holds", 3, None)
    problem = handout.HandoutNote("does it hold past 64 pages?\nFrom: Claim: recall holds", None, None)
    link = TypedLinkView(uuid.uuid4(), "contradicts", "recall on long texts", "llm", uuid.uuid4(), "Reader paper",
                         "keeps recall stable", "loses recall steadily")  # fmt: skip

    text = handout.render_handout(PAPER, None, [nugget], [link], [problem])

    assert text.startswith("# Gated \\#memory\n\nAda Lovelace, Alan Turing · 2024 · doi:10.1/x\n\n")
    assert "## Summary" not in text
    assert f"- Claim: recall holds (p. 3, [open](paperlab://papers/{PAPER.id}?page=3))" in text
    assert "- **Contradicts** · *Reader paper*: recall on long texts" in text
    assert '  > This paper: "keeps recall stable"\n  > Reader paper: "loses recall steadily"' in text
    assert "- does it hold past 64 pages?\n  From: Claim: recall holds" in text


def test_long_lists_are_capped_with_a_count_of_the_rest():
    nuggets = [handout.HandoutNote(f"Nugget {i}", None, None) for i in range(11)]
    problems = [handout.HandoutNote(f"Problem {i}?", None, None) for i in range(7)]
    links = [
        TypedLinkView(uuid.uuid4(), "agrees", f"link {i}", "llm", uuid.uuid4(), "Other", None, None) for i in range(6)
    ]
    text = handout.render_handout(PAPER, None, nuggets, links, problems)
    assert "- Nugget 7" in text and "- Nugget 8" not in text
    assert "- and 3 more in PaperLab" in text  # nuggets: 11, 8 shown
    assert "link 4" in text and "link 5" not in text and "- and 1 more in PaperLab" in text
    assert "- Problem 4?" in text and "- Problem 5?" not in text and "- and 2 more in PaperLab" in text


def test_the_readers_text_cannot_break_the_handouts_sections():
    summary = handout.HandoutNote("First paragraph.\n\n# Not a section\nSecond line.", None, None)
    nugget = handout.HandoutNote("Claim: one\n## Fake heading", None, None)
    link = TypedLinkView(uuid.uuid4(), "extends", "a #tag label", "llm", uuid.uuid4(), "Other",
                         "a quote\n\nthat wraps", "## their quote")  # fmt: skip

    text = handout.render_handout(PAPER, summary, [nugget], [link], [])

    assert "## Summary\n\nFirst paragraph.\n\n\\# Not a section\nSecond line." in text
    assert "- Claim: one\n  \\## Fake heading" in text
    assert '*Other*: a \\#tag label\n  > This paper: "a quote that wraps"\n  > Other: "\\#\\# their quote"' in text
    assert [line for line in text.splitlines() if line.startswith("## ")] == ["## Summary", "## Nuggets", "## Links"]


def test_a_code_fence_or_an_underline_in_the_readers_text_is_escaped():
    nugget = handout.HandoutNote("Claim: one\n```\nunclosed", None, None)
    problem = handout.HandoutNote("Is it open?\n---", None, None)
    text = handout.render_handout(PAPER, handout.HandoutNote("  ", None, None), [nugget], [], [problem])
    assert "  \\```" in text and "  \\---" in text
    assert "## Summary" not in text  # an empty summary is no section


async def add_summary(session, paper, provenance):
    note = Note(body="My summary.", provenance=provenance, kind=NoteKind.SUMMARY)
    session.add(note)
    await session.flush()
    await _link(session, note.id, [paper.id])
    await session.commit()


async def test_build_uses_the_readers_summary_kept_nuggets_open_problems_and_names_the_file_by_citekey(session):
    paper, nugget, _ = await with_nugget_and_assumption(session)
    output_id, _ = await draft(session, paper)
    await open_problems.keep_problem(session, paper.id, output_id, 0)
    await add_summary(session, paper, Provenance.LLM)  # untouched AI: not the reader's

    built = await handout.build_handout(session, paper.id)

    assert built.filename.endswith("-handout.md")
    assert "## Summary" not in built.markdown
    assert f"- {nugget.body} (p. {nugget.anchors[0].page}" in built.markdown
    assert "## Open problems\n\n- does this hold beyond the setting the paper tested?" in built.markdown
    for provenance in (Provenance.LLM_EDITED, Provenance.HUMAN):  # either is the reader's own
        await add_summary(session, paper, provenance)
        assert "## Summary\n\nMy summary." in (await handout.build_handout(session, paper.id)).markdown


async def test_build_lists_typed_links_and_refuses_a_paper_with_nothing_to_hand_out(session):
    a, b, _, _ = await two_papers(session)
    with pytest.raises(Conflict, match="nothing_to_hand_out"):
        await handout.build_handout(session, a.id)
    output_id, _ = await compare(session, a, b)
    await links_draft.keep_link(session, a.id, output_id, 0)
    assert "- **Agrees** · *Reader paper*" in (await handout.build_handout(session, a.id)).markdown


async def test_the_route_downloads_markdown_named_by_citekey_and_refuses_an_empty_paper(client, session):
    a, b, _, _ = await two_papers(session)
    assert (await client.get(f"/api/papers/{a.id}/handout.md")).status_code == 409
    output_id, _ = await compare(session, a, b)
    await links_draft.keep_link(session, a.id, output_id, 0)

    got = await client.get(f"/api/papers/{a.id}/handout.md")

    assert got.status_code == 200 and got.headers["content-type"].startswith("text/markdown")
    assert got.headers["content-disposition"].endswith('-handout.md"')
    assert got.text.startswith("# Memory paper")
