"""The quiz eval's pure summary (M80 spec §9)."""

import importlib.util
from pathlib import Path

_SPEC = importlib.util.spec_from_file_location("quiz_eval", Path(__file__).parents[1] / "scripts" / "quiz_eval.py")
quiz_eval = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(quiz_eval)


def row(**kw):
    base = {"step": "problem", "question": "Why?", "answerable": True, "no_answer_inside": True, "deeper": None,
            "quotes_kept": 2, "dropped": 0, "partial": False, "missed_lines": 0}  # fmt: skip
    return {**base, **kw}


def test_quiz_eval_table():
    rows = [
        row(),
        row(step="why_hard", deeper=True, partial=True, missed_lines=1, quotes_kept=1, dropped=1),
        row(step="key_idea", deeper=False, partial=True),  # not deeper: fails the question test
        row(answerable=False),
    ]

    report = quiz_eval.summarise(rows)

    t = quiz_eval.totals(rows)
    assert (t.questions, t.questions_pass) == (4, 2)
    assert (t.quotes_kept, t.quoted_or_dropped) == (7, 8)
    assert (t.partials, t.partials_with_missed) == (2, 1)
    assert "| 3 | key_idea | Why? | yes | yes | no | 2 |" in report
    assert "Questions passing all three: 2/4 (target ≥ 14/18: **not met**)" in report
    assert "Quoted lines kept, lower bound: 0.88 (target ≥ 0.8: met)" in report
    assert "Partial answers with a Missed line: 1/2 (target ≥ 5/6 of them: **not met**)" in report


def test_partial_target_is_a_share():
    """The design gives 9 partials (3 papers x 3 sections), not 6: 5 of 9 must not pass a 5-of-6 bar."""
    rows = [row(partial=True, missed_lines=int(i < 5)) for i in range(9)]
    assert "Partial answers with a Missed line: 5/9 (target ≥ 5/6 of them: **not met**)" in quiz_eval.summarise(rows)
    rows = [row(partial=True, missed_lines=int(i < 8)) for i in range(9)]
    assert "Partial answers with a Missed line: 8/9 (target ≥ 5/6 of them: met)" in quiz_eval.summarise(rows)
