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


TWO = (
    "The deductive part treats the related work as the basis of the analysis. "
    "The inductive part enables us to add any new themes that emerge from the data."
)


@pytest.mark.parametrize("gap", ["...", "…", "[...]", " [...] "])
def test_an_elided_quote_is_kept_when_every_piece_is_in_its_passage_in_order(gap):
    """The 2026-12-08 eval: 13 dropped check lines were quotes shortened with an ellipsis or joined across sentences."""
    line = f'Got: deductive then inductive [C1] "The deductive part treats the related work{gap}add any new themes"'

    assert parse_quiz_line(line, [TWO], cut=False) == QuizLine(
        "got", "deductive then inductive", "The deductive part treats the related work … add any new themes", 0
    )


def test_an_elided_quote_is_dropped_out_of_order_or_split_over_passages():
    out_of_order = 'Got: x [C1] "add any new themes ... The deductive part treats the related work"'
    other = "Our sample was small and drawn from one app."
    split = 'Got: x [C1] "The deductive part treats the related work ... drawn from one app"'

    assert parse_quiz_line(out_of_order, [TWO], cut=False) is None
    assert parse_quiz_line(split, [TWO, other], cut=False) is None


def test_a_quote_cut_short_is_kept_and_a_piece_under_three_words_is_left_out():
    cut_short = 'Got: x [C1] "The inductive part enables us to add any new themes..."'
    short_piece = 'Got: x [C1] "AUC [...] treats the related work as the basis [...] the data"'
    only_short = 'Got: x [C1] "The deductive ... the data"'

    assert parse_quiz_line(cut_short, [TWO], cut=False).quote == "The inductive part enables us to add any new themes"
    assert parse_quiz_line(short_piece, [TWO], cut=False).quote == "treats the related work as the basis"
    assert parse_quiz_line(only_short, [TWO], cut=False) is None


def test_never_says_is_dropped_when_the_section_says_it():
    """The eval's false Wrongs: "how they schedule flashcards" on a section about schedules for flashcards."""
    section = "The system chooses a deck according to some schedule, and presents the top flashcards to the learner."

    assert parse_quiz_line(f"Wrong: how they schedule flashcards {NEVER_SAYS}", [section], cut=False) is None
    assert parse_quiz_line(f"Wrong: it uses recurrence {NEVER_SAYS}", [section], cut=False) is not None


def test_never_says_keeps_a_number_the_section_lacks():
    section = "The participants slept in the lab for six weeks."

    assert parse_quiz_line(f"Wrong: they had 500 participants {NEVER_SAYS}", [section], cut=False) is not None


def test_an_elided_quote_stays_under_the_quote_cap():
    passage = " ".join(["word"] * 45) + " end " + " ".join(["other"] * 45) + " stop"
    line = 'Got: x [C1] "' + " ".join(["word"] * 45) + " end ... " + " ".join(["other"] * 45) + ' stop"'

    assert parse_quiz_line(line, [passage], cut=False) is None


def test_an_elided_quote_must_keep_its_numbers_and_most_of_its_words():
    passage = "The model achieves an AUC of 0.87 on the held-out test set."

    assert parse_quiz_line('Got: x [C1] "The model achieves an [...] AUC [...] 0.87"', [passage], cut=False) is None
    four_dots = 'Got: x [C1] "The model achieves an AUC .... on the held-out test set"'
    assert parse_quiz_line(four_dots, [passage], cut=False)


@pytest.mark.parametrize(
    ("section", "wrong"),
    [
        ("The model predicts 2 classes, not 3, from the data.", "it predicts 3 classes"),
        ("The study randomised participants into two arms of the trial.", "the study did not randomise participants"),
        ("The estimated bias was 10.0 across all runs of the model.", "the bias was 0.0"),
        ("The grid had 2 and 4 layers in the encoder.", "it was 2 and 4"),
    ],
)
def test_never_says_keeps_a_wrong_with_a_number_or_a_negation(section, wrong):
    assert parse_quiz_line(f"Wrong: {wrong} {NEVER_SAYS}", [section], cut=False) is not None
