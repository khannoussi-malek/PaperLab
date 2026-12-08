"""The pure background rules (M81 §5): which lines of a 'What this paper assumes' reply are kept."""

from pathlib import Path

import pytest

from app.core.papers.background_rules import MAX_ASKS, MAX_ASSUMES, ParsedItem, parse_background, ref_label

PASSAGE = "The lab collected data from two hundred adults over six weeks and measured their sleep."
PASSAGES = [PASSAGE]


def parse(content: str, n_refs: int = 3, passages: list[str] | None = None, existing: list[str] | None = None):
    return parse_background(content, n_refs, PASSAGES if passages is None else passages, existing or [])


def test_letter_label_in_range_kept_with_index():
    reply = parse("Assumes: layer normalization [B]", n_refs=3, passages=[])

    assert (reply.items, reply.dropped) == ([ParsedItem("background", "layer normalization", 2)], 0)
    assert parse("Assumes: layer normalization [AB]", n_refs=28, passages=[]).items[0].ref == 28


def test_labels_carry_no_number():
    """A paper's own [46] must not read as a list position: labels are letters, A to Z then AA, AB, ..."""
    assert [ref_label(k) for k in (1, 2, 26, 27, 28, 52, 53, 80)] == ["A", "B", "Z", "AA", "AB", "AZ", "BA", "CB"]
    assert parse("Assumes: layer normalization [R2]\nAssumes: layer normalization [2]", passages=[]).dropped == 2


def test_no_source_kept():
    reply = parse("Assumes: layer normalization (no source)", passages=[])

    assert reply.items == [ParsedItem("background", "layer normalization", None)]


def test_out_of_range_dropped():
    assert parse("Assumes: layer normalization [D]\nAssumes: layer normalization [AA]", n_refs=3).dropped == 2
    assert parse("Assumes: layer normalization [A]", n_refs=0).items == []


def test_pointer_forms_other_than_a_label_dropped():
    content = "\n".join([
        "Assumes: layer normalization https://example.com/paper",
        "Assumes: layer normalization doi:10.1/x",
        'Assumes: layer normalization "Attention Is All You Need"',
        "Assumes: layer normalization [c]",
        "Assumes: layer normalization [ C ]",
        "Assumes: layer normalization [C, D]",
        "Assumes: layer normalization [ABC]",
        "Assumes: layer normalization",
    ])  # fmt: skip

    reply = parse(content, n_refs=4, passages=[])

    assert (reply.items, reply.dropped) == ([], 8)


def test_concept_over_eight_words_dropped():
    nine = "one two three four five six seven eight nine"

    assert parse(f"Assumes: {nine} [A]", passages=[]).dropped == 1
    assert parse("Assumes: one two three four five six seven eight [A]", passages=[]).items == [
        ParsedItem("background", "one two three four five six seven eight", 1)
    ]


def test_ask_rules():
    too_short = "Ask: why now?"  # 2 words
    three = "Ask: why does this?"
    twenty_five = "Ask: " + " ".join(["word"] * 25) + "?"
    twenty_six = "Ask: " + " ".join(["word"] * 26) + "?"

    assert parse("Ask: why does this hold", passages=[]).dropped == 1
    assert parse(too_short, passages=[]).dropped == 1
    assert parse(twenty_six, passages=[]).dropped == 1
    assert parse(three, passages=[]).items == [ParsedItem("question", "why does this?", None)]
    assert parse(twenty_five, passages=[]).items == [ParsedItem("question", twenty_five[5:], None)]


def test_copy_of_eight_words_dropped():
    seven = "Assumes: the lab collected data from two hundred [A]"
    eight = "Assumes: the lab collected data from two hundred adults [A]"
    ask_seven = "Ask: the lab collected data from two hundred?"
    ask_eight = "Ask: the lab collected data from two hundred adults?"

    assert [item.text for item in parse(seven).items] == ["the lab collected data from two hundred"]
    assert parse(eight).dropped == 1
    assert [item.kind for item in parse(ask_seven).items] == ["question"]
    assert parse(ask_eight).dropped == 1


def test_caps():
    assumes = "\n".join(f"Assumes: concept number {i} [A]" for i in range(MAX_ASSUMES + 2))
    asks = "\n".join(f"Ask: question number {i} about sleep?" for i in range(MAX_ASKS + 2))

    assert (len(parse(assumes, passages=[]).items), parse(assumes, passages=[]).dropped) == (MAX_ASSUMES, 2)
    assert (len(parse(asks, passages=[]).items), parse(asks, passages=[]).dropped) == (MAX_ASKS, 2)


def test_repeats_dropped():
    assert parse("Assumes: layer normalization [A]", passages=[], existing=["Layer normalization"]).items == []
    assert parse("Assumes: layer normalization [A]\nAssumes: layer normalization [B]", passages=[]).dropped == 1
    curly = parse('Assumes: the "attention" mechanism [A]', passages=[], existing=["the “attention” mechanism"])
    assert curly.items == []


def test_list_markers_and_label_case_stripped():
    reply = parse("- assumes: layer normalization [B]\n1. ASK: why does this hold?", passages=[])

    assert reply.items == [
        ParsedItem("background", "layer normalization", 2),
        ParsedItem("question", "why does this hold?", None),
    ]


def test_junk_counted_and_blank_lines_not():
    reply = parse("Here are the assumptions:\n\nAssumes:", passages=[])

    assert (reply.items, reply.dropped) == ([], 2)


def test_the_prompts_label_forms_parse_and_its_number_example_does_not():
    """The v2 prompt shows [A] or [BC] as labels and [46] as a paper's own citation: the parser must agree."""
    prompt = (Path(__file__).parents[1] / "prompts" / "background.v2.md").read_text()
    assert "as [A] or [BC]" in prompt and "such as [46]" in prompt
    assert (
        parse("Assumes: layer normalization [A]\nAssumes: residual connections [BC]", n_refs=80, passages=[]).dropped
        == 0
    )
    assert parse("Assumes: layer normalization [46]", n_refs=80, passages=[]).dropped == 1


def test_a_label_needs_a_position_from_one():
    with pytest.raises(ValueError):
        ref_label(0)
