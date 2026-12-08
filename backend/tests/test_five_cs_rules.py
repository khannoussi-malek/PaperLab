"""The five Cs draft's pure rules (M81 §6): which lines of a draft's reply are kept, and which marks a draft reads."""

from uuid import uuid4

from app.core.notes.five_cs_rules import MAX_MARKS, parse_draft, pick_marks

MARKS = [uuid4() for _ in range(3)]
QUOTES = [
    "The gated memory bank keeps recall stable across long documents.",
    "Recall was measured on three benchmarks for every reader.",
    "Each reader studies one paper at a time with notes.",
]
COPY_QUOTE = "alpha beta gamma delta epsilon zeta eta theta iota"


def parse(content, marks=MARKS, quotes=QUOTES):
    return parse_draft(content, marks, quotes)


def test_four_cs_kept_with_mark_ids():
    content = "\n".join([
        "Category: A study of memory banks [M1]",
        "Context: It builds on prior recall work [M2]",
        "Correctness: The assumptions look sound [M3]",
        "Contributions: The approach and its evaluation [M1][M3]",
    ])  # fmt: skip

    reply = parse(content)

    assert [(line.c, line.text, line.mark_ids) for line in reply.lines] == [
        ("category", "A study of memory banks", [MARKS[0]]),
        ("context", "It builds on prior recall work", [MARKS[1]]),
        ("correctness", "The assumptions look sound", [MARKS[2]]),
        ("contributions", "The approach and its evaluation", [MARKS[0], MARKS[2]]),
    ]
    assert reply.dropped == 0


def test_clarity_and_unknown_labels_dropped_and_counted():
    content = "Clarity: Clear enough [M1]\nFocus: Something [M2]\nCategory: Kept [M1]"

    reply = parse(content)

    assert [line.c for line in reply.lines] == ["category"]
    assert reply.dropped == 2


def test_repeated_c_keeps_the_first():
    reply = parse("Category: First [M1]\nCategory: Second [M2]")

    assert [(line.text, line.mark_ids) for line in reply.lines] == [("First", [MARKS[0]])]
    assert reply.dropped == 1


def test_uncited_line_dropped():
    reply = parse("Category: No citation here\nContext: Fine [M1]")

    assert [line.c for line in reply.lines] == ["context"]
    assert reply.dropped == 1


def test_citations_out_of_range_or_malformed_dropped():
    forty = [uuid4() for _ in range(MAX_MARKS)]
    content = "\n".join([
        "Category: a [M0]",
        "Context: a [M41]",
        "Correctness: a [M01]",
        "Contributions: a [m2]",
        "Category: a [M2,M3]",
        "Context: a [M2] middle [M3]",
        "Contributions: a [M1] middle words",
    ])  # fmt: skip

    reply = parse(content, marks=forty)

    assert (reply.lines, reply.dropped) == ([], 7)
    assert parse("Category: ok [M40]", marks=forty).lines[0].mark_ids == [forty[39]]


def test_over_25_words_dropped():
    twenty_five = " ".join(["word"] * 25)

    assert parse(f"Category: {twenty_five} [M1]").dropped == 0
    assert parse(f"Category: {twenty_five} more [M1]").dropped == 1


def test_copied_run_of_eight_words_dropped():
    seven = "alpha beta gamma delta epsilon zeta eta"
    eight = "alpha beta gamma delta epsilon zeta eta theta"

    assert [line.text for line in parse(f"Category: {seven} [M1]", quotes=[COPY_QUOTE]).lines] == [seven]
    assert parse(f"Category: {eight} [M1]", quotes=[COPY_QUOTE]).dropped == 1


def test_list_markers_and_case():
    content = "- category: A [M1]\n2. CONTEXT: B [M2]\n* Correctness: C [M3]"

    reply = parse(content)

    assert [line.c for line in reply.lines] == ["category", "context", "correctness"]
    assert reply.dropped == 0


def test_pick_marks_keeps_all_under_the_limit():
    marks = list(range(MAX_MARKS))

    assert pick_marks(marks, section_of=lambda m: m % 2) == marks


def test_pick_marks_round_robin_keeps_late_sections():
    marks = [("A", i) for i in range(50)] + [("B", i) for i in range(10)] + [("C", 0)]

    picked = pick_marks(marks, section_of=lambda m: m[0])

    assert len(picked) == MAX_MARKS
    assert ("C", 0) in picked
    assert all(mark in picked for mark in marks if mark[0] == "B")
    assert picked == [mark for mark in marks if mark in picked]
