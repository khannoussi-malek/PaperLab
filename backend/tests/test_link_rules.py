"""The typed-links draft's pure rules: a relation between two papers, backed by a verbatim quote from each."""

import uuid

from app.core.papers.link_rules import MAX_LINKS, LinkFilter, LinkLine, link_label, pick_passages

A = [
    "Our gated memory bank keeps recall stable across very long documents of many pages.",
    "We train every model for a single day on eight graphics cards.",
]
B = [
    "A recurrent reader loses recall steadily as documents grow beyond a few pages.",
    "Longer training did not change recall in any of our runs.",
]
QA = '"keeps recall stable across very long documents"'
QB = '"loses recall steadily as documents grow beyond"'


def feed(*lines: str) -> LinkFilter:
    line_filter = LinkFilter(A, B)
    for line in lines:
        line_filter.feed(line)
    return line_filter


def test_keeps_a_well_formed_line():
    kept = feed(f"Contradicts: recall over long texts | A: {QA} [A1] | B: {QB} [B1]")
    assert kept.lines == [
        LinkLine(
            "contradicts", "recall over long texts",
            "keeps recall stable across very long documents", 0, "loses recall steadily as documents grow beyond", 0,
        )
    ]  # fmt: skip
    assert kept.dropped == 0


def test_drops_a_bad_kind_a_long_text_and_a_missing_side():
    long_text = " ".join(["word"] * 26)
    kept = feed(
        f"Supports: recall | A: {QA} [A1] | B: {QB} [B1]",
        f"Agrees: {long_text} | A: {QA} [A1] | B: {QB} [B1]",
        f"Agrees: recall | A: {QA} [A1]",
    )
    assert kept.lines == [] and kept.dropped == 3


def test_drops_a_quote_not_in_its_cited_passage_or_under_six_words():
    kept = feed(
        f"Agrees: recall | A: {QA} [A2] | B: {QB} [B1]",
        f'Agrees: recall | A: "keeps recall stable" [A1] | B: {QB} [B1]',
        f"Agrees: recall | A: {QA} [A9] | B: {QB} [B1]",
    )
    assert kept.lines == [] and kept.dropped == 3


def test_a_quote_is_checked_folded_across_a_broken_hyphen():
    line_filter = LinkFilter(["The cost- effective reader keeps recall high on long inputs."], B)
    line = line_filter.feed(f'Extends: cost | A: "cost-effective reader keeps recall high on long" [A1] | B: {QB} [B1]')
    assert line is not None and line.kind == "extends"


def test_caps_at_three_and_drops_a_repeat():
    lines = [f"Agrees: point {n} | A: {QA} [A1] | B: {QB} [B1]" for n in "abcd"]
    kept = feed(lines[0], lines[0], *lines[1:])
    assert len(kept.lines) == MAX_LINKS and kept.dropped == 2


def test_pick_passages_ranks_by_shared_words_and_keeps_order_on_ties():
    ids = [uuid.uuid4() for _ in range(3)]
    candidates = [(ids[0], "Nothing in common here."), (ids[1], "Recall across long documents."), (ids[2], "Recall.")]
    assert pick_passages(["long documents keep recall"], candidates, 2) == [ids[1], ids[2]]
    assert pick_passages([], candidates, 2) == [ids[0], ids[1]]


def test_link_label_keeps_short_text_and_cuts_long_text_at_a_word():
    assert link_label("recall over long texts") == "recall over long texts"
    long = "the gated memory keeps recall stable where the recurrent reader steadily loses it on long documents"
    label = link_label(long)
    assert len(label) <= 80 and label.endswith("…") and long.startswith(label[:-1]) and label[-2] != " "
