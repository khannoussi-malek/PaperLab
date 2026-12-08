"""The nuggets draft's pure rules (M83 §1): which lines of the reply are kept. No I/O: the service passes in the
model's text, the marks it sent (in [Mk] order), their quotes, and the marks that already back a kept nugget."""

import re
from dataclasses import dataclass, field
from uuid import UUID

from app.core.notes.finding_lines import grams
from app.core.notes.five_cs_rules import _LINE, _TAIL, _cited, _words

TYPES = ("claim", "method", "idea")
LABELS = {"claim": "Claim", "method": "Method", "idea": "Idea"}
MAX_NUGGETS = 5
MAX_LINE_WORDS = 25
_NUMBER = re.compile(r"\d+(?:\.\d+)?")


@dataclass(frozen=True)
class NuggetLine:
    type: str
    text: str
    mark_ids: list[UUID]


@dataclass
class NuggetFilter:
    """Feeds the reply's lines one at a time; keeps what passes (in reply order), counts what doesn't."""

    mark_ids: list[UUID]
    quotes: list[str]
    backed: frozenset[UUID] = frozenset()  # marks a kept nugget of this paper already rests on
    lines: list[NuggetLine] = field(default_factory=list)
    dropped: int = 0

    def __post_init__(self):
        self._quote_of = dict(zip(self.mark_ids, self.quotes, strict=True))

    def feed(self, raw_line: str) -> NuggetLine | None:
        if not raw_line.strip():
            return None
        line = self._candidate(raw_line)
        if line is None:
            self.dropped += 1
            return None
        self.lines.append(line)
        return line

    def _candidate(self, raw_line: str) -> NuggetLine | None:
        match = _LINE.match(raw_line)
        if match is None or match["label"].lower() not in TYPES or len(self.lines) >= MAX_NUGGETS:
            return None
        tail = _TAIL.match(match["body"])
        if tail is None:
            return None
        text = tail["text"].strip()
        mark_ids = _cited(tail["cites"], self.mark_ids)
        if not mark_ids or not 0 < len(_words(text)) <= MAX_LINE_WORDS or "[" in text or "]" in text:
            return None
        if set(mark_ids) <= self.backed or text.lower() in (line.text.lower() for line in self.lines):
            return None
        cited = [self._quote_of[mark_id] for mark_id in mark_ids]
        if grams([text]) & grams(cited):  # say it in your own words
            return None
        if set(_NUMBER.findall(text)) - {n for quote in cited for n in _NUMBER.findall(quote)}:
            return None
        return NuggetLine(match["label"].lower(), text, mark_ids)


def parse_nuggets(
    content: str, mark_ids: list[UUID], quotes: list[str], backed: frozenset[UUID] = frozenset()
) -> tuple[list[NuggetLine], int]:
    """The kept lines and the count of dropped ones. `mark_ids[k - 1]` is the mark cited as [Mk]."""
    line_filter = NuggetFilter(mark_ids, quotes, backed)
    for raw_line in content.splitlines():
        line_filter.feed(raw_line)
    return line_filter.lines, line_filter.dropped
