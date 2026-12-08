"""The pass-2 background rules (M81 §5, spec §5.1): which lines of the 'What this paper assumes' reply are kept. No I/O:
the service passes in the model's text, the references' count, the passages it was sent and the items already kept."""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

from app.core.chat import quotes

MAX_ASSUMES = 8
MAX_ASKS = 3
MAX_CONCEPT_WORDS = 8
ASK_WORDS = (3, 25)
COPY_WORDS = 8  # a line sharing this many consecutive words with a passage copies it
_CAPS = {"background": MAX_ASSUMES, "question": MAX_ASKS}
# A label, then the rest of the line; a leading list marker is not part of it.
_LINE = re.compile(r"^\s*(?:(?:[-*]|\d+\.)\s*)?(?P<label>assumes|ask)\s*:\s*(?P<body>.*?)\s*$", re.IGNORECASE)
# The pointer closes the concept: a reference's letter label ([A], [AB]) or the literal (no source). Labels carry no
# number, so the paper's own in-text citations ([46]) can't pass for a position in our list (2026-12-08 eval).
_POINTER = re.compile(r"\s*(?:\[(?P<label>[A-Z]{1,2})\]|\(no source\))$")
_WORD = re.compile(r"\w+(?:-\w+)*")


@dataclass(frozen=True)
class ParsedItem:
    kind: Literal["background", "question"]
    text: str
    ref: int | None  # 1-based position of the labelled reference; None for (no source) and for questions


@dataclass(frozen=True)
class BackgroundReply:
    items: list[ParsedItem]
    dropped: int  # every non-blank line not kept


def ref_label(k: int) -> str:
    """Pure: the 1-based position's label, spreadsheet-column style: A..Z, AA..AZ, BA.. (two letters cover 702)."""
    if k < 1:
        raise ValueError(f"reference positions start at 1, not {k}")
    label = ""
    while k:
        k, rest = divmod(k - 1, 26)
        label = chr(ord("A") + rest) + label
    return label


def _position(label: str) -> int:
    k = 0
    for letter in label:
        k = k * 26 + ord(letter) - ord("A") + 1
    return k


def _words(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def _grams(texts: Iterable[str]) -> set[tuple[str, ...]]:
    out: set[tuple[str, ...]] = set()
    for text in texts:
        words = _words(text)
        out.update(tuple(words[i : i + COPY_WORDS]) for i in range(len(words) - COPY_WORDS + 1))
    return out


def _question(body: str) -> ParsedItem | None:
    if not body.endswith("?") or not ASK_WORDS[0] <= len(_words(body)) <= ASK_WORDS[1]:
        return None
    return ParsedItem("question", body, None)


def _concept(body: str, n_refs: int) -> ParsedItem | None:
    pointer = _POINTER.search(body)
    if pointer is None:
        return None
    concept = body[: pointer.start()].strip()
    if not concept or len(_words(concept)) > MAX_CONCEPT_WORDS or "[" in concept or "]" in concept:
        return None
    ref = _position(pointer["label"]) if pointer["label"] is not None else None
    if ref is not None and not 1 <= ref <= n_refs:
        return None
    return ParsedItem("background", concept, ref)


def _candidate(line: str, n_refs: int) -> ParsedItem | None:
    match = _LINE.match(line)
    if match is None:
        return None
    if match["label"].lower() == "ask":
        return _question(match["body"])
    return _concept(match["body"], n_refs)


class BackgroundFilter:
    """Feeds the reply's lines one at a time; keeps what passes, counts what doesn't."""

    def __init__(self, n_refs: int, passages: list[str], existing: list[str]):
        self.n_refs = n_refs
        self.items: list[ParsedItem] = []
        self.dropped = 0
        self._copied = _grams(passages)
        self._seen = {quotes.fold(text) for text in existing}

    def feed(self, raw_line: str) -> ParsedItem | None:
        if not raw_line.strip():
            return None
        item = _candidate(raw_line, self.n_refs)
        if item is None or self._refused(item):
            self.dropped += 1
            return None
        self.items.append(item)
        self._seen.add(quotes.fold(item.text))
        return item

    def _refused(self, item: ParsedItem) -> bool:
        kept_of_kind = sum(1 for kept in self.items if kept.kind == item.kind)
        return (
            kept_of_kind >= _CAPS[item.kind]
            or quotes.fold(item.text) in self._seen
            or any(gram in self._copied for gram in _grams([item.text]))
        )


def parse_background(content: str, n_refs: int, passages: list[str], existing: list[str]) -> BackgroundReply:
    line_filter = BackgroundFilter(n_refs, passages, existing)
    for line in content.splitlines():
        line_filter.feed(line)
    return BackgroundReply(line_filter.items, line_filter.dropped)
