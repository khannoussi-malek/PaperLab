"""A manuscript's LaTeX source as prose sentences with exact offsets, hashes and cite keys (M27d)."""

import hashlib
import re
from dataclasses import dataclass

from pylatexenc.latex2text import LatexNodes2Text

from app.core.manuscripts.manuscript_bib import CITE, COMMENT

LATEX = LatexNodes2Text()
FLOAT_ENVS = "tabular|table|figure|tikzpicture|axis|lstlisting|verbatim|minted|thebibliography"
MATH_ENVS = "equation|align|gather|multline|eqnarray|displaymath"
# Masked with BOUNDARY (a sentence never crosses it), MATH (invisible to sentence ends: the sentence runs on through
# it) or IGNORED (a space).
BOUNDARY, MATH, IGNORED = "\0", "\1", " "
FLOATS = re.compile(rf"\\begin\{{({FLOAT_ENVS})(\*?)\}}.*?\\end\{{\1\2\}}", re.S)
DISPLAY_MATH = [
    re.compile(rf"\\begin\{{({MATH_ENVS})(\*?)\}}.*?\\end\{{\1\2\}}", re.S),
    re.compile(r"(?<!\\)\$\$.*?(?<!\\)\$\$", re.S),
    re.compile(r"\\\[.*?\\\]", re.S),
]
INLINE_MATH = [re.compile(r"(?<!\\)\$[^$]*?(?<!\\)\$", re.S), re.compile(r"\\\(.*?\\\)", re.S)]
TOKENS = [
    re.compile(r"\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])?"),
    re.compile(r"\\item\b(?:\s*\[[^\]]*\])?"),
    re.compile(r"\\(?:maketitle|bibliographystyle\{[^}]*\})"),
]
ARG_COMMANDS = re.compile(
    r"\\(?:(part|chapter|(?:sub)*section|(?:sub)?paragraph|caption|input|include|bibliography|usepackage|documentclass"
    r"|label|ref))\*?(?:\s*\[[^\]]*\])?\s*\{"
)
IGNORED_COMMANDS = {"label", "ref"}
ABBREVIATIONS = {
    "al",
    "e.g",
    "i.e",
    "cf",
    "vs",
    "Fig",
    "Figs",
    "Eq",
    "Eqs",
    "Sec",
    "Tab",
    "Ref",
    "No",
    "Dr",
    "approx",
    "resp",
}
INITIALISM = re.compile(r"(?:[A-Za-z]\.)+[A-Za-z]")
WS = " \t\r\n" + MATH
LAST_WORD = re.compile(r"[A-Za-z][A-Za-z.]*$")
BLANK_LINE = re.compile(r"\n[ \t]*\n")
CLOSERS = (")", '"', "''", "}")
MIN_WORDS = 4


@dataclass(frozen=True)
class Sentence:
    start: int
    end: int
    raw: str
    norm: str
    hash: str
    plain: str
    keys: tuple[str, ...]


def claim_hash(raw: str) -> str:
    return hashlib.sha256(re.sub(r"\s+", " ", raw.strip()).encode()).hexdigest()


OWN_REF = re.compile(r"\\(?:[cC]|[aA]uto|eq|name|page|[vV])?ref\*?\{")  # \ref, \cref, \autoref…; never \href


def to_plain(raw: str) -> str:
    text = COMMENT.sub("", raw)
    for pattern in DISPLAY_MATH:
        text = pattern.sub(" [math] ", text)
    text = re.sub(r"~?\s*" + CITE.pattern, "", text)
    text = re.sub(r"\\label\{[^}]*\}|" + OWN_REF.pattern + r"[^}]*\}", "", text).replace("~", " ")
    return " ".join(LATEX.latex_to_text(text).split())


THIS_PAPER, OTHER_SOURCE = "[this paper]", "[other source]"


def scoped_plain(raw: str, key: str) -> str:
    """The plain sentence with each citation replaced by where it points: [this paper] for the group holding `key`,
    [other source] for the rest, so one paper is judged only on the part it is cited for."""

    def mark(m: re.Match) -> str:
        return f" {THIS_PAPER if key in {k.strip() for k in m.group(1).split(',')} else OTHER_SOURCE}"

    return to_plain(CITE.sub(mark, COMMENT.sub("", raw)))


# a cite command with its optional arguments captured: natbib's [pre][post], biblatex's postnote
_CITE_ARGS = re.compile(r"\\[A-Za-z]*[Cc]ite[A-Za-z]*\*?((?:\s*\[[^\]]*\]){0,2})\s*\{([^}]*)\}")
_PAGES = re.compile(r"\bpp?\.?(?:\\ |~|\s)*(\d+)(?:\s*(?:-{1,3}|–|—)\s*(\d+))?")


def cited_pages(raw: str, key: str) -> tuple[int, int] | None:
    """The page range a citation of `key` points at (\\citep[p.~4]{k}, \\citep[see][pp.~12--14]{a,k}): its last
    optional argument, the postnote. The first such citation in the sentence; None when it names no page."""
    for m in _CITE_ARGS.finditer(COMMENT.sub("", raw)):
        if key in {k.strip() for k in m.group(2).split(",")} and m.group(1):
            post = re.findall(r"\[([^\]]*)\]", m.group(1))[-1]
            if found := _PAGES.search(post):
                lo = int(found.group(1))
                return lo, int(found.group(2) or lo)
    return None


def points_inside(raw: str) -> bool:
    """True when the sentence refers to one of the manuscript's own sections, tables, figures or equations."""
    return OWN_REF.search(COMMENT.sub("", raw)) is not None


def _blank_comments(text: str) -> str:
    return COMMENT.sub(lambda m: " " * len(m.group()), text)


def _brace_end(text: str, open_at: int) -> int:
    """Index just past the brace group opening at `open_at` (the end of text when it never closes)."""
    depth, i = 0, open_at
    while i < len(text):
        if text[i] == "\\":
            i += 1
        elif text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return len(text)


def _mask(text: str) -> str:
    """The comment-blanked text with every non-prose piece overwritten (same length, so offsets stay valid)."""
    chars = list(text)

    def put(a: int, b: int, fill: str) -> None:
        chars[a:b] = fill * (b - a)

    begin = text.find("\\begin{document}")
    if begin >= 0:
        put(0, begin + len("\\begin{document}"), BOUNDARY)
    end = text.find("\\end{document}")
    if end >= 0:
        put(end, len(text), BOUNDARY)

    def run(pattern: re.Pattern, fill: str) -> None:
        for m in pattern.finditer("".join(chars)):
            put(m.start(), m.end(), fill)

    run(FLOATS, BOUNDARY)
    for pattern in DISPLAY_MATH:
        run(pattern, MATH)
    for pattern in TOKENS:
        run(pattern, BOUNDARY)
    for m in ARG_COMMANDS.finditer("".join(chars)):
        put(m.start(), _brace_end(text, m.end() - 1), IGNORED if m.group(1) in IGNORED_COMMANDS else BOUNDARY)
    for pattern in INLINE_MATH:
        run(pattern, MATH)
    return "".join(chars)


LOOKBACK = 64  # the last word before a period is never longer than this


def _chunk_ends(chunk: str):
    """Yield the (exclusive) end offset of each sentence in a chunk free of blank lines and boundaries."""
    for m in re.finditer(r"[.?!]", chunk):
        i = m.end()
        while (c := next((c for c in CLOSERS if chunk.startswith(c, i)), None)) is not None:
            i += len(c)
        if i < len(chunk) and not chunk[i].isspace():
            continue
        word = LAST_WORD.search(chunk, max(0, m.start() - LOOKBACK), m.start()) if m.group() == "." else None
        word = word.group() if word else ""
        if word in ABBREVIATIONS or (len(word) == 1 and word.isupper()):
            continue
        if i < len(chunk) and INITIALISM.fullmatch(word):  # U.S. in mid-text; at a chunk end it does end
            continue
        yield i
    yield len(chunk)


def sentence_spans(text: str) -> list[tuple[int, int, str]]:
    """(start, end, raw) of every sentence, before the plain-text filter. Cheap: no LaTeX-to-text conversion."""
    blanked = _blank_comments(text)
    masked = _mask(blanked)
    spans: list[tuple[int, int, str]] = []
    for segment in re.finditer(r"[^\0]+", masked):
        base = segment.start()
        cuts = [(0, 0)] + [(m.start(), m.end()) for m in BLANK_LINE.finditer(segment.group())]
        bounds = [(c[1], n[0]) for c, n in zip(cuts, cuts[1:] + [(len(segment.group()),) * 2])]
        for a, b in bounds:
            chunk, pos = segment.group()[a:b], 0
            for stop in _chunk_ends(chunk):
                piece = chunk[pos:stop]
                lead = len(piece) - len(piece.lstrip(WS))
                start, end = base + a + pos + lead, base + a + pos + len(piece.rstrip(WS))
                pos = stop
                if text[start:end].strip():
                    spans.append((start, end, text[start:end]))
    return spans


def split_sentences(text: str) -> list[Sentence]:
    blanked = _blank_comments(text)
    found: list[Sentence] = []
    for start, end, raw in sentence_spans(text):
        plain = to_plain(raw)
        if len(plain.split()) < MIN_WORDS:
            continue
        keys = tuple(
            dict.fromkeys(k.strip() for g in CITE.findall(blanked[start:end]) for k in g.split(",") if k.strip())
        )
        found.append(Sentence(start, end, raw, " ".join(raw.split()), claim_hash(raw), plain, keys))
    return found


def in_range(sentences: list[Sentence], start: int, end: int) -> list[Sentence]:
    """The sentences overlapping [start, end); an empty range gives the one containing `start`."""
    if start >= end:
        return [s for s in sentences if s.start <= start <= s.end][:1]
    return [s for s in sentences if s.start < end and s.end > start]


def cite_spans(text: str) -> list[tuple[str, int]]:
    """Every cited key with the 1-based line of its command (comments ignored)."""
    blanked = _blank_comments(text)
    return [
        (key.strip(), blanked.count("\n", 0, m.start()) + 1)
        for m in CITE.finditer(blanked)
        for key in m.group(1).split(",")
        if key.strip()
    ]


def normalize_newlines(text: str) -> str:
    """CRLF and lone CR become LF, as in the editor's buffer, so offsets and line numbers agree."""
    return text.replace("\r\n", "\n").replace("\r", "\n")
