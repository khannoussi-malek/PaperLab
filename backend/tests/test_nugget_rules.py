"""The nuggets draft's line rules: a claim, method or idea in the reader's words, resting on the marks they kept."""

import uuid

from app.core.notes.nugget_rules import MAX_NUGGETS, NuggetFilter, NuggetLine, parse_nuggets

M1, M2, M3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
IDS = [M1, M2, M3]
QUOTES = [
    "We replace recurrence with attention layers that read the whole input at once.",
    "The model reaches 92 BLEU on the held-out test set after a single day of training.",
    "We assume the training labels are clean and drawn from the same distribution as the test set.",
]


def parse(content: str, backed: frozenset = frozenset()):
    return parse_nuggets(content, IDS, QUOTES, backed)


def test_keeps_a_claim_citing_a_kept_mark():
    lines, dropped = parse("Claim: attention alone can stand in for recurrence [M1]")
    assert lines == [NuggetLine("claim", "attention alone can stand in for recurrence", [M1])]
    assert dropped == 0


def test_a_type_may_repeat_but_a_text_may_not():
    lines, dropped = parse(
        "Idea: reading the input in one pass [M1]\n"
        "Idea: label noise is assumed away [M3]\n"
        "Method: reading the input in one pass [M1]"
    )
    assert [(line.type, line.text) for line in lines] == [
        ("idea", "reading the input in one pass"),
        ("idea", "label noise is assumed away"),
    ]
    assert dropped == 1


def test_drops_a_line_with_no_or_a_bad_citation():
    lines, dropped = parse("Claim: attention wins\nClaim: attention wins again [M9]\nClaim: it wins [C1]")
    assert lines == [] and dropped == 3


def test_drops_a_line_over_25_words():
    lines, dropped = parse("Claim: " + " ".join(["word"] * 26) + " [M1]")
    assert lines == [] and dropped == 1


def test_drops_a_line_copying_six_words_of_its_mark():
    lines, dropped = parse("Claim: it replaces recurrence with attention layers that read [M1]")
    assert lines == [] and dropped == 1


def test_drops_a_number_the_cited_marks_do_not_hold():
    lines, dropped = parse("Claim: a 92 point score [M1]\nClaim: a 92 point score in a day [M2]")
    assert [line.mark_ids for line in lines] == [[M2]] and dropped == 1


def test_drops_a_line_whose_marks_all_back_a_kept_nugget():
    reply = "Idea: one pass over the input [M1]\nIdea: one pass, fast to train [M1][M2]"
    lines, dropped = parse(reply, frozenset({M1}))
    assert [line.mark_ids for line in lines] == [[M1, M2]] and dropped == 1


def test_keeps_at_most_five():
    reply = "\n".join(f"Idea: point number {word} about attention [M1]" for word in "abcdefg")
    lines, dropped = parse(reply)
    assert len(lines) == MAX_NUGGETS and dropped == 2


def test_an_unknown_label_and_a_blank_line():
    line_filter = NuggetFilter(IDS, QUOTES)
    assert line_filter.feed("   ") is None and line_filter.dropped == 0
    assert line_filter.feed("Summary: attention [M1]") is None and line_filter.dropped == 1
    assert line_filter.feed("- method: train for one day [M2]") == NuggetLine("method", "train for one day", [M2])
