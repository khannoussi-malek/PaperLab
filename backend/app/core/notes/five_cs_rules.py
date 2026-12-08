"""The five Cs draft's pure rules (M81 §6): which marks a draft reads, and which lines of its reply are kept. No I/O:
the service passes in the model's text, the marks it sent (in [Mk] order) and their quotes."""

import re
from collections.abc import Callable, Hashable, Sequence
from dataclasses import dataclass, field
from itertools import zip_longest
from typing import TypeVar
from uuid import UUID

CS = ("category", "context", "correctness", "contributions")
LABELS = {"category": "Category", "context": "Context", "correctness": "Correctness", "contributions": "Contributions"}
MAX_MARKS = 40
MAX_LINE_WORDS = 25
COPY_WORDS = 8  # a line sharing this many consecutive words with a sent quote copies it
MIN_KEPT = 3

T = TypeVar("T")
# A label, then the rest of the line; a leading list marker is not part of it.
_LINE = re.compile(r"^\s*(?:(?:[-*]|\d+\.)\s*)?(?P<label>[A-Za-z]+)\s*:\s*(?P<body>.*?)\s*$")
# The citations close the line: one or more bracketed tokens at its end.
_TAIL = re.compile(r"^(?P<text>.*?)(?P<cites>(?:\s*\[[^\[\]]*\])+)$")
_CITE = re.compile(r"\[M([1-9]\d*)\]")
_TOKEN = re.compile(r"\[[^\[\]]*\]")
_WORD = re.compile(r"\w+(?:-\w+)*")


@dataclass(frozen=True)
class DraftLine:
    c: str
    text: str
    mark_ids: list[UUID]


@dataclass(frozen=True)
class DraftReply:
    lines: list[DraftLine]
    dropped: int  # every non-blank line not kept


def pick_marks(marks: Sequence[T], section_of: Callable[[T], Hashable], limit: int = MAX_MARKS) -> list[T]:
    """At most `limit` marks, round-robin by section (each section's first mark, then each one's second, ...), in the
    input's reading order. Sections are taken in their first-appearance order."""
    if len(marks) <= limit:
        return list(marks)
    by_section: dict[Hashable, list[int]] = {}
    for index, mark in enumerate(marks):
        by_section.setdefault(section_of(mark), []).append(index)
    round_robin = [i for row in zip_longest(*by_section.values()) for i in row if i is not None]
    return [marks[i] for i in sorted(round_robin[:limit])]


def _words(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def _grams(texts: list[str]) -> set[tuple[str, ...]]:
    out: set[tuple[str, ...]] = set()
    for text in texts:
        words = _words(text)
        out.update(tuple(words[i : i + COPY_WORDS]) for i in range(len(words) - COPY_WORDS + 1))
    return out


def _cited(cites: str, mark_ids: list[UUID]) -> list[UUID] | None:
    """The marks a citation run names, first-cited first, each once; None when a token is malformed or out of range."""
    ks = _CITE.findall(cites)
    if len(ks) != len(_TOKEN.findall(cites)) or any(not 1 <= int(k) <= len(mark_ids) for k in ks):
        return None
    return list(dict.fromkeys(mark_ids[int(k) - 1] for k in ks))


@dataclass
class DraftFilter:
    """Feeds the reply's lines one at a time; keeps what passes (in reply order), counts what doesn't."""

    mark_ids: list[UUID]
    quotes: list[str]
    lines: list[DraftLine] = field(default_factory=list)
    dropped: int = 0

    def __post_init__(self):
        self._copied = _grams(self.quotes)

    def feed(self, raw_line: str) -> DraftLine | None:
        if not raw_line.strip():
            return None
        line = self._candidate(raw_line)
        if line is None or any(gram in self._copied for gram in _grams([line.text])):
            self.dropped += 1
            return None
        self.lines.append(line)
        return line

    def _candidate(self, raw_line: str) -> DraftLine | None:
        match = _LINE.match(raw_line)
        if match is None or match["label"].lower() not in CS:
            return None
        c = match["label"].lower()
        tail = _TAIL.match(match["body"])
        if tail is None or c in (line.c for line in self.lines):
            return None
        text = tail["text"].strip()
        mark_ids = _cited(tail["cites"], self.mark_ids)
        if not mark_ids or not 0 < len(_words(text)) <= MAX_LINE_WORDS or "[" in text or "]" in text:
            return None
        return DraftLine(c, text, mark_ids)


def parse_draft(content: str, mark_ids: list[UUID], quotes: list[str]) -> DraftReply:
    """The draft's kept lines and the count of dropped ones. `mark_ids[k - 1]` is the mark cited as [Mk]."""
    line_filter = DraftFilter(mark_ids, quotes)
    for raw_line in content.splitlines():
        line_filter.feed(raw_line)
    return DraftReply(line_filter.lines, line_filter.dropped)
