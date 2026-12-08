"""The open-problems draft's pure rules (M83 §3): which lines of the reply are kept. No I/O: the service passes in the
model's text and its numbered inputs, tag → text ("N1" a kept nugget, "M1" an assumption mark, "R1" a rebuild-check
line, "L1" a contradicting link)."""

import re
from dataclasses import dataclass, field

MAX_PROBLEMS = 5
MAX_WORDS = 25
_LINE = re.compile(
    r"^\s*(?:(?:[-*]|\d+\.)\s*)?open problem\s*:\s*(?P<text>.*?)(?P<cites>(?:\s*\[[^\[\]]*\])+)\s*$", re.I
)
_TOKEN = re.compile(r"\[([^\[\]]*)\]")
_NUMBER = re.compile(r"\d+(?:\.\d+)?")


@dataclass(frozen=True)
class ProblemLine:
    text: str
    cites: list[str]  # the input tags it rests on, first-cited first, each once


@dataclass
class ProblemFilter:
    """Feeds the reply's lines one at a time; keeps what passes (in reply order), counts what doesn't."""

    inputs: dict[str, str]
    lines: list[ProblemLine] = field(default_factory=list)
    dropped: int = 0

    def feed(self, raw_line: str) -> ProblemLine | None:
        if not raw_line.strip():
            return None
        line = self._candidate(raw_line)
        if line is None:
            self.dropped += 1
            return None
        self.lines.append(line)
        return line

    def _candidate(self, raw_line: str) -> ProblemLine | None:
        match = _LINE.match(raw_line)
        if match is None or len(self.lines) >= MAX_PROBLEMS:
            return None
        text, tags = match["text"].strip(), _TOKEN.findall(match["cites"])
        if not tags or any(tag not in self.inputs for tag in tags):
            return None
        if not 0 < len(text.split()) <= MAX_WORDS or "[" in text or "]" in text:
            return None
        if text.lower() in (line.text.lower() for line in self.lines):
            return None
        cites = list(dict.fromkeys(tags))
        cited_numbers = set(_NUMBER.findall(" ".join(self.inputs[tag] for tag in cites)))
        if not set(_NUMBER.findall(text)) <= cited_numbers:
            return None
        return ProblemLine(text, cites)
