"""The pass-1 marks' pure rules (M81 §2.3, D303, D304): which lines of a section's reply are kept, and what a kept
mark says. No I/O: the service passes in the model's text, the passages it was sent and the quotes already kept."""

import re
from collections.abc import Iterable
from dataclasses import dataclass

from app.core.chat import quotes

MARK_SET: tuple[tuple[str, str], ...] = (
    ("question", "Research question"),
    ("claim", "Claim"),
    ("evidence", "Evidence"),
    ("assumption", "Assumption"),
)
CATEGORIES = tuple(key for key, _ in MARK_SET)
MIN_MARK_WORDS = 6  # a mark names a sentence, not a phrase
MAX_PER_SECTION = 6
# A label, an optional [Cn], then the quote in straight or typographic quote marks: the whole line.
_LINE = re.compile(
    r'^\s*(?P<label>question|claim|evidence|assumption)\s*:\s*(?:\[C(?P<n>\d+)\]\s*)?["“](?P<quote>.+?)["”]\s*$',
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ParsedMark:
    category: str
    quote: str
    passage: int  # 0-based


@dataclass(frozen=True)
class MarkReply:
    marks: list[ParsedMark]
    dropped: int  # every non-blank line not kept


def paper_words(quote: str, passage: str) -> str | None:
    """The shortest run of whole words of the passage, as the paper wrote them, whose fold holds the quote's fold;
    None when no run does. A window that holds the quote keeps holding it as it widens, so one pass suffices."""
    words = passage.split()
    target = quotes.fold(quote)
    best: tuple[int, int] | None = None
    end = 0
    for start in range(len(words)):
        end = max(end, start + 1)
        while end <= len(words) and target not in quotes.fold(" ".join(words[start:end])):
            end += 1
        if end > len(words):
            break  # no run from here on holds the quote either: a later start only drops words
        if best is None or end - start < best[1] - best[0]:
            best = (start, end)
    return None if best is None else " ".join(words[best[0] : best[1]])


def _parse_line(line: str, passages: list[str]) -> ParsedMark | None:
    match = _LINE.match(line)
    if match is None:
        return None
    named = int(match["n"]) if match["n"] else None
    located = quotes.locate(match["quote"], named, passages)
    if located is None:
        return None
    kept, passage = located
    stored = paper_words(kept, passages[passage])  # the paper's own characters, not the model's
    if stored is None or len(stored.split()) < MIN_MARK_WORDS:
        return None
    return ParsedMark(match["label"].lower(), stored, passage)


def _repeats(quote: str, seen: list[str]) -> bool:
    """A quote the reader already has, or one that holds it or is held by it, is the same sentence."""
    folded = quotes.fold(quote)
    return any(folded in earlier or earlier in folded for earlier in seen)


def parse_marks(content: str, passages: list[str], existing: Iterable[str] = ()) -> MarkReply:
    marks: list[ParsedMark] = []
    seen = [folded for folded in (quotes.fold(q) for q in existing) if folded]
    dropped = 0
    for line in content.splitlines():
        if not line.strip():
            continue
        mark = _parse_line(line, passages)
        if mark is None or len(marks) >= MAX_PER_SECTION or _repeats(mark.quote, seen):
            dropped += 1
            continue
        marks.append(mark)
        seen.append(quotes.fold(mark.quote))
    return MarkReply(marks, dropped)
