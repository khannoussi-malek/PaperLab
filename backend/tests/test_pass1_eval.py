"""The first-pass eval's pure summary (M81 spec §9)."""

import importlib.util
from pathlib import Path

_SPEC = importlib.util.spec_from_file_location("pass1_eval", Path(__file__).parents[1] / "scripts" / "pass1_eval.py")
pass1_eval = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(pass1_eval)


def paper(**kw):
    base = {
        "title": "A paper", "marks_kept": 8, "marks_dropped": 2, "invented_pointers": 0, "questions": [],
        "judged_marks": [{"quote": "Recall stays stable.", "category": "claim", "category_ok": True},
                         {"quote": "We ask why.", "category": "evidence", "category_ok": False}],
        "background": [{"text": "softmax", "ref_title": "Bridle 1990", "pointer_relevant": True},
                       {"text": "beam search", "ref_title": None, "pointer_relevant": None}],
        "draft": [{"c": "category", "text": "A systems paper.", "supported": True},
                  {"c": "context", "text": "Builds on X.", "supported": False}],
    }  # fmt: skip
    return {**base, **kw}


def test_pass1_eval_report():
    result = {"model": "paperlab-chat", "papers": [paper(), paper(title="Second", marks_kept=6, marks_dropped=4)]}

    t = pass1_eval.totals(result)
    report = pass1_eval.summarise(result)

    assert (t.marks_kept, t.marks_dropped) == (14, 6)
    assert (t.categories, t.categories_ok) == (4, 2)
    assert (t.pointers, t.pointers_relevant) == (2, 2)  # a "no source found" row is not a pointer
    assert (t.lines, t.lines_supported) == (4, 2)
    assert "| softmax | Bridle 1990 | yes |" in report and "| beam search | no source found | – |" in report
    assert "Mark lines kept by the rule: 0.70 (target ≥ 0.7: met)" in report
    assert "Marks in the right category: 2/4 (target ≥ 24/30: **not met**)" in report
    assert "Invented pointers: 0 (target 0: met)" in report


def test_spread_keeps_order_and_reaches_the_end():
    assert pass1_eval.spread(list(range(5)), 10) == [0, 1, 2, 3, 4]
    picked = pass1_eval.spread(list(range(30)), 10)
    assert picked == sorted(picked) and len(picked) == 10 and picked[-1] >= 27
