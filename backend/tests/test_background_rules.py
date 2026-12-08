"""The pure background rules (M81 §5): which lines of a 'What this paper assumes' reply are kept."""

from app.core.papers.background_rules import MAX_ASKS, MAX_ASSUMES, ParsedItem, parse_background

PASSAGE = "The lab collected data from two hundred adults over six weeks and measured their sleep."
PASSAGES = [PASSAGE]


def parse(content: str, n_refs: int = 3, passages: list[str] | None = None, existing: list[str] | None = None):
    return parse_background(content, n_refs, PASSAGES if passages is None else passages, existing or [])


def test_rk_in_range_kept_with_index():
    reply = parse("Assumes: layer normalization [R2]", n_refs=3, passages=[])

    assert (reply.items, reply.dropped) == ([ParsedItem("background", "layer normalization", 2)], 0)


def test_no_source_kept():
    reply = parse("Assumes: layer normalization (no source)", passages=[])

    assert reply.items == [ParsedItem("background", "layer normalization", None)]


def test_out_of_range_dropped():
    assert parse("Assumes: layer normalization [R0]\nAssumes: layer normalization [R4]", n_refs=3).dropped == 2
    assert parse("Assumes: layer normalization [R1]", n_refs=0).items == []


def test_pointer_forms_other_than_Rk_dropped():
    content = "\n".join([
        "Assumes: layer normalization https://example.com/paper",
        "Assumes: layer normalization doi:10.1/x",
        'Assumes: layer normalization "Attention Is All You Need"',
        "Assumes: layer normalization [r3]",
        "Assumes: layer normalization [ R3 ]",
        "Assumes: layer normalization [R3, R4]",
        "Assumes: layer normalization [R01]",
        "Assumes: layer normalization",
    ])  # fmt: skip

    reply = parse(content, n_refs=4, passages=[])

    assert (reply.items, reply.dropped) == ([], 8)


def test_concept_over_eight_words_dropped():
    nine = "one two three four five six seven eight nine"

    assert parse(f"Assumes: {nine} [R1]", passages=[]).dropped == 1
    assert parse("Assumes: one two three four five six seven eight [R1]", passages=[]).items == [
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
    seven = "Assumes: the lab collected data from two hundred [R1]"
    eight = "Assumes: the lab collected data from two hundred adults [R1]"
    ask_seven = "Ask: the lab collected data from two hundred?"
    ask_eight = "Ask: the lab collected data from two hundred adults?"

    assert [item.text for item in parse(seven).items] == ["the lab collected data from two hundred"]
    assert parse(eight).dropped == 1
    assert [item.kind for item in parse(ask_seven).items] == ["question"]
    assert parse(ask_eight).dropped == 1


def test_caps():
    assumes = "\n".join(f"Assumes: concept number {i} [R1]" for i in range(MAX_ASSUMES + 2))
    asks = "\n".join(f"Ask: question number {i} about sleep?" for i in range(MAX_ASKS + 2))

    assert (len(parse(assumes, passages=[]).items), parse(assumes, passages=[]).dropped) == (MAX_ASSUMES, 2)
    assert (len(parse(asks, passages=[]).items), parse(asks, passages=[]).dropped) == (MAX_ASKS, 2)


def test_repeats_dropped():
    assert parse("Assumes: layer normalization [R1]", passages=[], existing=["Layer normalization"]).items == []
    assert parse("Assumes: layer normalization [R1]\nAssumes: layer normalization [R2]", passages=[]).dropped == 1
    curly = parse('Assumes: the "attention" mechanism [R1]', passages=[], existing=["the “attention” mechanism"])
    assert curly.items == []


def test_list_markers_and_label_case_stripped():
    reply = parse("- assumes: layer normalization [R2]\n1. ASK: why does this hold?", passages=[])

    assert reply.items == [
        ParsedItem("background", "layer normalization", 2),
        ParsedItem("question", "why does this hold?", None),
    ]


def test_junk_counted_and_blank_lines_not():
    reply = parse("Here are the assumptions:\n\nAssumes:", passages=[])

    assert (reply.items, reply.dropped) == ([], 2)
