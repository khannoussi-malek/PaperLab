"""The open-problems draft's pure rules (M83 §3): which lines of the reply are kept."""

from app.core.notes.open_problem_rules import MAX_PROBLEMS, ProblemFilter, ProblemLine

INPUTS = {
    "N1": "Claim: one memory store holds recall steady on long texts",
    "M1": "We assume every document fits in 64 pages.",
    "R1": "Why recall should stay flat past the tested lengths",
    "L1": "recall on long texts (with Reader paper)",
}


def run(*lines: str) -> ProblemFilter:
    problems = ProblemFilter(INPUTS)
    for line in lines:
        problems.feed(line)
    return problems


def test_keeps_a_cited_question_with_its_tags_in_order_each_once():
    problems = run("Open problem: does recall hold on documents longer than tested? [R1][N1][R1]")
    assert problems.lines == [ProblemLine("does recall hold on documents longer than tested?", ["R1", "N1"])]
    assert problems.dropped == 0


def test_drops_an_uncited_line_an_unknown_tag_a_wrong_label_and_an_over_long_question():
    problems = run(
        "Open problem: what happens with no citation at all?",
        "Open problem: what about the fifth input? [N5]",
        "Question: does it hold elsewhere? [N1]",
        "Open problem: " + " ".join(["word"] * 26) + " [N1]",
        "Open problem: a [bracket] inside the text [N1]",
    )
    assert problems.lines == [] and problems.dropped == 5


def test_drops_a_number_none_of_the_cited_inputs_has():
    problems = run("Open problem: does it hold past 128 pages? [M1]", "Open problem: does it hold past 64 pages? [M1]")
    assert [line.text for line in problems.lines] == ["does it hold past 64 pages?"]
    assert problems.dropped == 1


def test_caps_at_five_and_drops_a_repeat():
    lines = [
        f"Open problem: question {word} stays open? [R1]" for word in ("one", "two", "three", "four", "five", "six")
    ]
    problems = run("Open problem: question one stays open? [L1]", *lines)
    assert len(problems.lines) == MAX_PROBLEMS == 5
    assert problems.dropped == 2  # the repeat of "one", then "six" past the cap


def test_a_blank_line_is_neither_kept_nor_dropped():
    problems = run("", "   ")
    assert problems.lines == [] and problems.dropped == 0
