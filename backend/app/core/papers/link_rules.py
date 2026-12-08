"""The typed-links draft's pure rules (M83 §2): which lines of the reply are kept, which passages it reads, and a
link's label. No I/O: the service passes in the model's text and the two papers' passage texts in [Ak] / [Bk] order."""

import re
from dataclasses import dataclass, field
from uuid import UUID

from app.core.chat.quotes import fold

KINDS = ("agrees", "extends", "contradicts")
MAX_LINKS = 3
MAX_TEXT_WORDS = 25
QUOTE_WORDS = (6, 60)
LABEL_MAX_CHARS = 80  # paper_links' own cap
_LINE = re.compile(
    r"^\s*(?:(?:[-*]|\d+\.)\s*)?(?P<kind>[A-Za-z]+)\s*:\s*(?P<text>[^|]*?)\s*"
    r"\|\s*A\s*:\s*[\"“](?P<a>[^\"”]+)[\"”]\s*\[A(?P<ai>\d+)\]\s*"
    r"\|\s*B\s*:\s*[\"“](?P<b>[^\"”]+)[\"”]\s*\[B(?P<bi>\d+)\]\s*$"
)
_WORD = re.compile(r"\w+")
_STOP = frozenset("this that with from have their these those which were been into than they them also such more most "
                  "only over each other some what when where while very much many".split())  # fmt: skip


@dataclass(frozen=True)
class LinkLine:
    kind: str
    text: str
    a_quote: str
    a_index: int  # 0-based passage of this paper
    b_quote: str
    b_index: int  # 0-based passage of the other paper


def _holds(quote: str, texts: list[str], number: str) -> int | None:
    """The 0-based passage index when passage `number` (1-based) holds the quote and it is 6–60 words, else None."""
    index = int(number) - 1
    folded = fold(quote)
    if not 0 <= index < len(texts) or not QUOTE_WORDS[0] <= len(folded.split()) <= QUOTE_WORDS[1]:
        return None
    return index if folded in fold(texts[index]) else None


@dataclass
class LinkFilter:
    """Feeds the reply's lines one at a time; keeps what passes (in reply order), counts what doesn't."""

    a_texts: list[str]
    b_texts: list[str]
    lines: list[LinkLine] = field(default_factory=list)
    dropped: int = 0

    def feed(self, raw_line: str) -> LinkLine | None:
        if not raw_line.strip():
            return None
        line = self._candidate(raw_line)
        if line is None:
            self.dropped += 1
            return None
        self.lines.append(line)
        return line

    def _candidate(self, raw_line: str) -> LinkLine | None:
        match = _LINE.match(raw_line)
        if match is None or match["kind"].lower() not in KINDS or len(self.lines) >= MAX_LINKS:
            return None
        text = match["text"].strip()
        if not 0 < len(text.split()) <= MAX_TEXT_WORDS or "[" in text:
            return None
        if text.lower() in (line.text.lower() for line in self.lines):
            return None
        a_index = _holds(match["a"], self.a_texts, match["ai"])
        b_index = _holds(match["b"], self.b_texts, match["bi"])
        if a_index is None or b_index is None:
            return None
        return LinkLine(match["kind"].lower(), text, match["a"].strip(), a_index, match["b"].strip(), b_index)


def parse_links(content: str, a_texts: list[str], b_texts: list[str]) -> tuple[list[LinkLine], int]:
    line_filter = LinkFilter(a_texts, b_texts)
    for raw_line in content.splitlines():
        line_filter.feed(raw_line)
    return line_filter.lines, line_filter.dropped


def _content_words(text: str) -> set[str]:
    return {word for word in _WORD.findall(text.lower()) if len(word) > 3 and word not in _STOP}


def pick_passages(query_texts: list[str], candidates: list[tuple[UUID, str]], k: int) -> list[UUID]:
    """The ids of the k candidates sharing the most content words with the query texts; ties keep the input order.
    # ponytail: lexical overlap, no model. Use retrieval.retrieve once both papers are sure to have vectors."""
    wanted = set().union(*(_content_words(text) for text in query_texts)) if query_texts else set()
    ranked = sorted(enumerate(candidates), key=lambda item: (-len(wanted & _content_words(item[1][1])), item[0]))
    return [chunk_id for _, (chunk_id, _) in ranked[:k]]


def link_label(text: str) -> str:
    """The text as a paper link's label: whole when it fits, else cut at the last word within 79 characters + '…'."""
    if len(text) <= LABEL_MAX_CHARS:
        return text
    cut = text[: LABEL_MAX_CHARS - 1]
    return cut[: cut.rfind(" ")].rstrip(" ,;:") + "…" if " " in cut else cut + "…"
