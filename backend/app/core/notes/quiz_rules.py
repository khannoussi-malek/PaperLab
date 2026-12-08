"""The quiz's pure rules (M80 §4-§5.2, D296-D298): where a question starts on the ladder, what a question may say, and
which lines of a check are kept. No I/O: the service passes in the model's text and the passages it was sent."""

import re
from dataclasses import dataclass
from typing import Literal, cast

from app.core.chat import quotes
from app.core.notes import finding_lines
from app.domain.sections import Role

Step = Literal["problem", "why_hard", "key_idea", "evidence", "assumed"]
Verdict = Literal["got", "missed", "wrong"]
LADDER: tuple[Step, ...] = ("problem", "why_hard", "key_idea", "evidence", "assumed")
START: dict[Role, Step] = {
    "abstract": "problem",
    "intro": "problem",
    "other": "problem",
    "back": "problem",
    "related": "why_hard",
    "method": "key_idea",
    "results": "evidence",
    "discussion": "evidence",
    "limitations": "assumed",
    "conclusion": "assumed",
}
NEVER_SAYS = "(the section never says this)"
MAX_QUESTION_WORDS = 30
MIN_QUESTION_WORDS = 3  # "Question: ?" or "Why?" asks nothing about the section
COPY_RUN = 8  # a question sharing this many consecutive words with the passages copies them
MISSED_WORDS = 12
OWN_WORDS = 15  # Got and Wrong: the model's own words
MAX_LINES = 6
VERDICT_ORDER: dict[str, int] = {"missed": 0, "wrong": 1, "got": 2}
_QUESTION_LABEL = re.compile(r"^question\s*:\s*", re.IGNORECASE)
_LINE = re.compile(r"^(got|missed|wrong)\s*:\s*(.*)$", re.IGNORECASE)
# An elision inside a quote: "...", "…" or either in square brackets.
_GAP = re.compile(r"\s*(?:\[\s*(?:\.{3,}|…+)\s*\]|\.{3,}|…+)\s*")
ELIDED_SHARE = (2, 3)  # an elided quote's checked pieces must hold this share of its words
# Words too common to show the section states a point; a word of 3 letters or fewer never counts either.
_COMMON = frozenset(
    "they them their this that these those with from have does about which what when were been into only also than "
    "then some more most such very will would could should there here uses used using make made".split()
)
SAYS_SHARE = (2, 3)  # a "never says" Wrong is distrusted when this share of its words is in the section
_NEGATION = frozenset("not no never nor without none neither cannot".split())
# The model's words, an optional [Cn], then the quote in straight or typographic quote marks.
_CITED = re.compile(r'^(?P<text>.*?)\s*(?:\[C(?P<n>\d+)\])?\s*["“](?P<quote>.+?)["”]$')


@dataclass(frozen=True)
class QuizLine:
    verdict: Verdict
    text: str  # the model's own words, label and quote removed
    quote: str | None  # as quotes.locate kept it
    passage: int | None  # 0-based index into the passages


@dataclass(frozen=True)
class QuizCheck:
    lines: list[QuizLine]
    dropped: int


def ladder_step(role: Role, rounds_answered: int) -> Step:
    """The step a section's next question asks at: the role's start, one step deeper per answered round, capped."""
    index = LADDER.index(START[role]) + rounds_answered
    return LADDER[min(index, len(LADDER) - 1)]


def _words(text: str) -> list[str]:
    return re.findall(r"\w+(?:-\w+)*", quotes.fold(text))


def _runs(words: list[str], size: int) -> set[tuple[str, ...]]:
    return {tuple(words[i : i + size]) for i in range(len(words) - size + 1)}


def _copies_a_run(question: str, passages: list[str]) -> bool:
    copied = set().union(*(_runs(_words(passage), COPY_RUN) for passage in passages))
    return bool(_runs(_words(question), COPY_RUN) & copied)


def parse_question(content: str, passages: list[str]) -> str | None:
    """The question without its label, or None when it breaks §4: labelled, 3 to 30 words, ending in '?', no copied
    8-word run of the passages. (reads_as_wording is not used: it was built for check lines and refuses fair
    questions such as ones with "for example"; the copy rule is what keeps a question from quoting its answer.)"""
    cleaned = finding_lines.clean_line(content)
    label = _QUESTION_LABEL.match(cleaned)
    if label is None:
        return None
    question = cleaned[label.end() :]
    if not MIN_QUESTION_WORDS <= len(question.split()) <= MAX_QUESTION_WORDS or not question.endswith("?"):
        return None
    if _copies_a_run(question, passages):
        return None
    return question


def _fits(text: str, verdict: str) -> bool:
    limit = MISSED_WORDS if verdict == "missed" else OWN_WORDS
    return 0 < len(text.split()) <= limit


def _section_says(text: str, passages: list[str]) -> bool:
    """Whether the section holds the point's words: SAYS_SHARE of them, by their first five letters at a word start.
    The 2026-12-08 eval's false Wrongs ("how they schedule flashcards") all pass. A point with a number or a negation
    is never judged this way: a bag of words can't tell "2 classes, not 3" from "3 classes".
    ponytail: word order is invisible too, so "the model beats the baseline" passes on a section saying the reverse and
    that Wrong is dropped (less feedback, never a false verdict); sentence-level matching if that shows up."""
    words = re.findall(r"\w+", quotes.fold(text).replace("n't", " not"))
    if any(c.isdigit() for c in text) or _NEGATION.intersection(words):
        return False
    content = [w for w in words if len(w) > 3 and w not in _COMMON]
    if len(content) < 2:
        return False
    section = " ".join(quotes.fold(p) for p in passages)
    found = sum(1 for w in content if re.search(rf"\b{re.escape(w[:5])}", section))
    return found * SAYS_SHARE[1] >= len(content) * SAYS_SHARE[0]


def _never_says(verdict: str, text: str, passages: list[str], cut: bool) -> QuizLine | None:
    """A Wrong line that says the section never states the point. Only trusted when the whole section was sent, and
    not when the section holds the point's words."""
    if verdict != "wrong" or cut or not _fits(text, verdict) or _section_says(text, passages):
        return None
    return QuizLine("wrong", text, None, None)


def _elided(quote: str, named: int | None, passages: list[str]) -> tuple[str, int] | None:
    """A quote shortened or cut with an ellipsis. Its pieces of QUOTE_MIN_WORDS or more must all be in the first such
    piece's passage, in order; shorter pieces ("AUC", "and validate") match anywhere, so they are left out of the
    kept quote rather than checked. Kept as the checked pieces joined by " … "."""
    if not _GAP.search(quote):
        return None
    every = [piece.strip() for piece in _GAP.split(quote) if piece.strip()]
    pieces = [piece for piece in every if len(piece.split()) >= quotes.QUOTE_MIN_WORDS]
    left_out = [piece for piece in every if piece not in pieces]
    if not pieces or any(c.isdigit() for piece in left_out for c in piece):
        return None
    if sum(len(p.split()) for p in pieces) * ELIDED_SHARE[1] < sum(len(p.split()) for p in every) * ELIDED_SHARE[0]:
        return None
    first = quotes.locate(pieces[0], named, passages)
    if first is None:
        return None
    source, at = quotes.fold(passages[first[1]]), 0
    for piece in pieces:
        found = source.find(quotes.fold(piece), at)
        if found < 0:
            return None
        at = found + len(quotes.fold(piece))
    kept = " … ".join(pieces)
    return (kept, first[1]) if len(kept) <= quotes.QUOTE_MAX_CHARS else None


def _cited(verdict: str, body: str, passages: list[str]) -> QuizLine | None:
    """A line whose quote must be found in a passage (quotes.locate); the named [Cn] is tried first."""
    match = _CITED.match(body)
    if match is None or not _fits(match.group("text"), verdict):
        return None
    named = int(match.group("n")) if match.group("n") else None
    found = quotes.locate(match.group("quote"), named, passages) or _elided(match.group("quote"), named, passages)
    if found is None:
        return None
    quote, passage = found
    return QuizLine(cast(Verdict, verdict), match.group("text").strip(), quote, passage)


def parse_quiz_line(raw: str, passages: list[str], cut: bool) -> QuizLine | None:
    """One line of a check as a QuizLine, or None when it breaks §5.2. `cut`: the section was cut to the budget."""
    match = _LINE.match(finding_lines.clean_line(raw))
    if match is None:
        return None
    verdict = match.group(1).lower()
    body = match.group(2).strip()
    if body.endswith(NEVER_SAYS):
        return _never_says(verdict, body[: -len(NEVER_SAYS)].strip(), passages, cut)
    return _cited(verdict, body, passages)


def parse_quiz_check(content: str, passages: list[str], cut: bool) -> QuizCheck:
    """The kept lines in the order Missed, Wrong, Got, at most MAX_LINES. Every non-blank line not kept (rejected or
    over the cap) is counted in `dropped`."""
    raw_lines = [line for line in content.splitlines() if line.strip()]
    parsed = [parse_quiz_line(line, passages, cut) for line in raw_lines]
    valid = sorted((line for line in parsed if line is not None), key=lambda line: VERDICT_ORDER[line.verdict])
    kept = valid[:MAX_LINES]
    return QuizCheck(lines=kept, dropped=len(raw_lines) - len(kept))
