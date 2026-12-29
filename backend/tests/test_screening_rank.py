import random
import time
import uuid

from app.core.search.screening_rank import Doc, StopHint, rank, stop_hint, tokens


def _doc(text, label=None):
    return Doc(id=uuid.uuid4(), text=text, label=label)


def test_tokens_lowercase_drops_stop_words_and_single_characters():
    assert tokens("The RCT of Sleep, a 2x trial") == ["rct", "sleep", "2x", "trial"]


def test_untrained_without_both_kinds_of_decision_keeps_found_order():
    docs = [_doc("sleep trial", True), _doc("a"), _doc("b")]
    assert rank(docs) == ([docs[1].id, docs[2].id], False)


def test_hit_sharing_words_with_positives_ranks_first():
    docs = [
        _doc("randomised controlled trial of sleep deprivation in adults", True),
        _doc("a survey of graph neural networks for molecules", False),
        _doc("graph neural network benchmark for molecules"),  # found first, looks negative
        _doc("sleep deprivation randomised trial in older adults"),  # looks positive
    ]
    ids, trained = rank(docs)
    assert trained is True
    assert ids == [docs[3].id, docs[2].id]


def test_maybe_counts_as_positive_by_label_true():
    docs = [_doc("sleep memory", True), _doc("protein folding", False), _doc("protein structure"), _doc("sleep study")]
    assert rank(docs)[0][0] == docs[3].id


def test_equal_scores_keep_found_order_and_empty_text_is_fine():
    docs = [_doc("sleep", True), _doc("protein", False), _doc(""), _doc("")]
    assert rank(docs) == ([docs[2].id, docs[3].id], True)


NOT = "not_relevant"


def test_the_streak_counts_not_relevant_until_the_first_other_decision():
    hint = stop_hint([NOT, NOT, "maybe", NOT], found=1, unscreened=96, trained=True)
    assert (hint.streak, hint.show) == (2, False)


def test_a_streak_shows_95_percent_recall_only_when_chance_cannot_explain_it():
    """19 found: under 95% recall means at least 2 were still there when the streak began. In 100 papers, drawing k
    of them and missing both has probability C(98, k) / C(100, k), first under 5% at k = 78."""
    assert stop_hint([NOT] * 77, found=19, unscreened=23, trained=True) == StopHint(77, 78, False)
    assert stop_hint([NOT] * 78, found=19, unscreened=22, trained=True) == StopHint(78, 78, True)


def test_more_found_needs_a_shorter_streak_because_a_miss_would_leave_more_behind():
    few = stop_hint([], found=19, unscreened=1000, trained=True).threshold
    many = stop_hint([], found=200, unscreened=1000, trained=True).threshold
    assert many < few < 1000


def test_no_stop_hint_untrained_or_with_nothing_found_or_nothing_left_to_doubt():
    assert stop_hint([NOT] * 90, found=19, unscreened=10, trained=False).show is False
    assert stop_hint([NOT] * 90, found=0, unscreened=10, trained=True).show is False
    assert stop_hint([], found=5, unscreened=0, trained=True) == StopHint(0, 0, True)


def test_three_thousand_abstracts_rank_in_under_a_second():
    rng = random.Random(1)
    words = [f"w{i}" for i in range(20000)]
    docs = [
        _doc(" ".join(rng.choices(words, k=200)), True if i < 30 else False if i < 100 else None) for i in range(3000)
    ]
    start = time.perf_counter()
    rank(docs)
    assert time.perf_counter() - start < 1.0  # planning spike: ~0.45 s
