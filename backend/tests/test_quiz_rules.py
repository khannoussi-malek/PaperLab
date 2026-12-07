"""The quiz's pure rules (M80 §4-§5.2): the ladder, the question's shape and the check's line rule."""

import pytest

from app.core.notes import quiz_rules
from app.core.notes.quiz_rules import (
    NEVER_SAYS,
    QuizLine,
    ladder_step,
    parse_question,
    parse_quiz_check,
    parse_quiz_line,
)

PASSAGE = "The model uses scaled dot product attention throughout."


@pytest.mark.parametrize(
    ("role", "rounds", "step"),
    [
        ("method", 0, "key_idea"),
        ("intro", 0, "problem"),
        ("abstract", 0, "problem"),
        ("results", 0, "evidence"),
        ("discussion", 0, "evidence"),
        ("limitations", 0, "assumed"),
        ("conclusion", 0, "assumed"),
        ("related", 0, "why_hard"),
        ("other", 0, "problem"),
        ("back", 0, "problem"),
    ],
)
def test_ladder_starts_by_role(role, rounds, step):
    assert ladder_step(role, rounds) == step


def test_ladder_deepens_and_caps():
    assert ladder_step("intro", 1) == "why_hard"
    assert ladder_step("intro", 9) == "assumed"
    assert ladder_step("method", 2) == "assumed"


def test_parse_question_keeps_a_good_one():
    assert parse_question("Question: Why does the method avoid recurrence?", [PASSAGE]) == (
        "Why does the method avoid recurrence?"
    )


def test_parse_question_refuses_without_a_label():
    assert parse_question("Why does the method avoid recurrence?", [PASSAGE]) is None


def test_parse_question_refuses_more_than_thirty_words():
    long_question = " ".join(["why"] + ["alpha"] * 30) + "?"

    assert parse_question(f"Question: {long_question}", [PASSAGE]) is None


def test_parse_question_refuses_an_empty_or_one_word_question():
    assert parse_question("Question: ?", [PASSAGE]) is None
    assert parse_question("Question: Why?", [PASSAGE]) is None


def test_parse_question_refuses_without_a_question_mark():
    assert parse_question("Question: Explain the method.", [PASSAGE]) is None


def test_parse_question_refuses_a_copied_eight_word_run():
    passage = ["We find scaled dot product attention throughout every layer helps training."]
    copied = "Question: Does scaled dot product attention throughout every layer helps training?"

    assert parse_question(copied, passage) is None


def test_got_with_found_quote_is_kept():
    line = 'Got: uses attention [C1] "scaled dot product attention throughout"'

    assert parse_quiz_line(line, [PASSAGE], cut=False) == QuizLine(
        "got", "uses attention", "scaled dot product attention throughout", 0
    )


def test_unfound_quote_is_dropped():
    line = 'Got: uses attention [C1] "a sentence the section never wrote"'

    assert parse_quiz_check(line, [PASSAGE], cut=False).lines == []
    assert parse_quiz_check(line, [PASSAGE], cut=False).dropped == 1


def test_missed_over_twelve_words_is_dropped():
    topic = " ".join(["word"] * 13)
    line = f'Missed: {topic} [C1] "scaled dot product attention"'

    assert parse_quiz_line(line, [PASSAGE], cut=False) is None


def test_wrong_never_says_kept_unless_cut():
    line = f"Wrong: it uses recurrence {NEVER_SAYS}"

    kept = parse_quiz_check(line, [PASSAGE], cut=False)
    dropped = parse_quiz_check(line, [PASSAGE], cut=True)

    assert kept.lines == [QuizLine("wrong", "it uses recurrence", None, None)]
    assert dropped.lines == []
    assert dropped.dropped == 1


def test_unknown_label_and_order_and_cap():
    found = 'Missed: attention [C1] "scaled dot product attention"'
    lines = [
        'Got: first [C1] "scaled dot product attention"',
        found,
        "Maybe: junk line",
        f"Wrong: recurrence {NEVER_SAYS}",
        *['Got: more [C1] "uses scaled dot product"'] * 4,
    ]

    check = parse_quiz_check("\n".join(lines), [PASSAGE], cut=False)

    assert [line.verdict for line in check.lines] == ["missed", "wrong", "got", "got", "got", "got"]
    assert len(check.lines) == 6
    assert check.dropped == 2  # the junk line and the overflow Got


def test_curly_quotes_and_ligatures_are_found():
    passage = "The ﬁnal results show a clear gain."
    line = "Got: shows the gain “final results show a clear gain”"

    assert parse_quiz_line(line, [passage], cut=False) == QuizLine(
        "got", "shows the gain", "final results show a clear gain", 0
    )


def test_parse_question_keeps_one_with_for_example():
    passages = ["We evaluate the model on two translation tasks and one parsing task."]

    question = quiz_rules.parse_question(
        "Question: What kind of task, for example, do they test beyond translation?", passages
    )

    assert question == "What kind of task, for example, do they test beyond translation?"
