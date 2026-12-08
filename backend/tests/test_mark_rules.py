"""The pure mark rules (M81 §2.3): which lines of a section's reply are kept, and what a kept mark says."""

from app.core.papers.mark_rules import MAX_PER_SECTION, ParsedMark, paper_words, parse_marks

P1 = "The lab collected data from two hundred adults over six weeks."
P2 = "Participants who slept longer recalled more word pairs the next day."
P3 = "Our method reduces the error rate by a third on every benchmark."
PASSAGES = [P1, P2, P3]


def test_kept_with_category_and_passage():
    reply = parse_marks(f'\nClaim: [C2] "{P2}"\n\n', PASSAGES)

    assert reply.marks == [ParsedMark("claim", P2, 1)]
    assert reply.dropped == 0  # blank lines aren't counted


def test_unknown_label_dropped():
    reply = parse_marks(f'Opinion: "{P2}"', PASSAGES)

    assert (reply.marks, reply.dropped) == ([], 1)


def test_quote_not_in_passages_dropped():
    reply = parse_marks('Claim: "The moon is made of cheese and nothing else."', PASSAGES)

    assert (reply.marks, reply.dropped) == ([], 1)


def test_five_word_quote_dropped():
    reply = parse_marks('Evidence: "The method reduces the error"', ["The method reduces the error here."])

    assert (reply.marks, reply.dropped) == ([], 1)


def test_repeat_inside_one_reply_dropped():
    reply = parse_marks(f'Claim: "{P2}"\nEvidence: "{P2}"', PASSAGES)

    assert (reply.marks, reply.dropped) == ([ParsedMark("claim", P2, 1)], 1)


def test_existing_quote_dropped():
    fragment = "Participants who slept longer recalled more word pairs"

    assert parse_marks(f'Claim: "{P2}"', PASSAGES, existing=[P2]).marks == []
    assert parse_marks(f'Claim: "{fragment}"', PASSAGES, existing=[P2]).marks == []


def test_cap_six_per_section():
    passages = [f"Sentence number {i} describes an independent measured outcome." for i in range(8)]
    content = "\n".join(f'Claim: "{passage}"' for passage in passages)

    reply = parse_marks(content, passages)

    assert (len(reply.marks), reply.dropped) == (MAX_PER_SECTION, 2)


def test_curly_quotes_and_ligatures_are_kept():
    passage = "The findings show that the cost- effective method wins."
    reply = parse_marks("Evidence: [C1] “The ﬁndings show that the cost-effective method wins.”", [passage])

    assert reply.marks == [ParsedMark("evidence", "The findings show that the cost- effective method wins.", 0)]


def test_case_changed_quote_stored_as_the_paper_text():
    passage = "The model reaches ninety percent accuracy on every benchmark we ran."
    reply = parse_marks('Claim: "the model reaches ninety percent accuracy on every benchmark we ran."', [passage])

    assert reply.marks == [
        ParsedMark("claim", "The model reaches ninety percent accuracy on every benchmark we ran.", 0)
    ]


def test_paper_words_is_the_shortest_window_of_the_passage():
    assert paper_words("gamma delta epsilon", "Alpha beta gamma delta epsilon zeta eta") == "gamma delta epsilon"
    assert paper_words("nothing like this", "Alpha beta gamma delta epsilon") is None


def test_missing_citation_still_found():
    reply = parse_marks(f'Assumption: "{P3}"', [P1, P2, P3])

    assert reply.marks == [ParsedMark("assumption", P3, 2)]


def test_prompt_v2_leaves_descriptions_and_signposts_unmarked():
    """The 2026-12-08 eval filed method descriptions, signposts, cited theory and limits as Claims: v2 names each."""
    from app.core.papers import marks

    assert marks.PROMPT_VERSION == 2
    system = marks.SYSTEM_PROMPT
    assert "Leave unmarked" in system
    assert "We compare X to three baselines" in system  # a method description is none of the four
    assert "Our paper addresses this gap in three ways." in system  # a signpost
    assert "a premise taken from earlier work" in system and "a limit the authors acknowledge" in system


def test_prompt_v2_template_fills_its_four_fields():
    from app.core.papers import marks

    filled = marks.PROMPT_TEMPLATE.format(title="T", section="S", role="intro", context="[C1] text")
    assert "Paper: T" in filled and "Section: S" in filled and "[C1] text" in filled
    assert "A sentence announcing what the paper" in marks.SYSTEM_PROMPT  # a signpost is not a Question
