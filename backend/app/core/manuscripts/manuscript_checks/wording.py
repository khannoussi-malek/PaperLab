"""P15: stock AI phrases ("it is worth noting") in prose; reads wording_lists.toml (S2P B2). M85: claim statements
with no evidence in their sentence, and claims with no stated assumption anywhere (Keshav & Ganjali §6)."""

import re
import tomllib
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from app.core.manuscripts.manuscript_checks.base import Check, CheckContext, Finding
from app.core.manuscripts.manuscript_sentences import _blank_comments, _mask, sentence_spans

LISTS = Path(__file__).with_name("wording_lists.toml")
DEFAULT_HINT = "Say it plainly or cut it; PaperLab never rewrites your text."
PROOF = re.compile(r"\\begin\{proof\}.*?\\end\{proof\}", re.S)


@dataclass(frozen=True)
class Rule:
    id: str
    pattern: re.Pattern
    why: str
    severity: str
    hint: str
    skip_sentence: tuple[re.Pattern, ...] = ()
    skip_after: re.Pattern | None = None


@cache
def _lists() -> dict:
    return tomllib.loads(LISTS.read_text(encoding="utf-8"))


@cache
def load_rules() -> dict[str, tuple[Rule, ...]]:
    data = _lists()
    return {
        "ai_phrase": tuple(
            Rule(
                e["id"], re.compile(e["pattern"], re.I), e["why"],
                e.get("severity", "warning"), e.get("hint", DEFAULT_HINT),
            )
            for e in data["ai_phrase"]
        ),
        "overclaim": tuple(
            Rule(
                e["id"], re.compile(e["pattern"], re.I), e["why"], e.get("severity", "warning"), e["hint"],
                tuple(re.compile(data["guards"][g], re.I) for g in e.get("skip_sentence_if", ())),
                re.compile(e["skip_after"], re.I) if "skip_after" in e else None,
            )
            for e in data["overclaim"]
        ),
    }


def prose(text: str) -> tuple[str, str]:
    """(comment-blanked text for line numbers, prose with comments, proofs, math, headings, floats and ~ blanked).
    Same length as `text`, so offsets agree."""
    blanked = _blank_comments(text)
    no_proof = PROOF.sub(lambda m: re.sub(r"[^\n]", " ", m.group()), blanked)
    return blanked, re.sub(r"[\0\1~]", " ", _mask(no_proof))


def _ai_phrase(ctx: CheckContext) -> list[Finding]:
    found = []
    for path in sorted(p for p in ctx.files if p.endswith(".tex")):
        blanked, text = prose(ctx.files[path])
        for rule in load_rules()["ai_phrase"]:
            for m in rule.pattern.finditer(text):
                shown = " ".join(m.group().split())
                found.append(Finding(
                    "wording.ai_phrase", rule.severity, path, blanked.count("\n", 0, m.start()) + 1,
                    f'"{shown}" reads like stock AI phrasing: {rule.why}', rule.hint,
                ))
    return sorted(found, key=lambda f: (f.file, f.line))


def _sentence(blanked: str, spans: list[tuple[int, int, str]], start: int, end: int) -> str:
    """The sentence holding [start, end), comments blanked so a commented-out \\cite never excuses it; when the
    splitter found none there, the text between the nearest sentence ends, so a neighbouring sentence never does."""
    hit = [blanked[s:e] for s, e, _ in spans if s <= start <= e][:1]
    if hit:
        return hit[0]
    left = max(blanked.rfind(c, 0, start) for c in ".?!") + 1
    ends = [i for i in (blanked.find(c, end) for c in ".?!") if i >= 0]
    return blanked[left : min(ends) if ends else len(blanked)]


def _file_overclaims(path: str, text: str) -> list[Finding]:
    found = []
    blanked, scan = prose(text)
    spans = None  # found lazily: most files never hit a guarded rule
    for rule in load_rules()["overclaim"]:
        for m in rule.pattern.finditer(scan):
            if rule.skip_after and rule.skip_after.match(scan, m.end()):
                continue
            if rule.skip_sentence:
                spans = sentence_spans(text) if spans is None else spans
                raw = _sentence(blanked, spans, m.start(), m.end())
                if any(g.search(raw) for g in rule.skip_sentence):
                    continue
            shown = " ".join(m.group().split())
            found.append(Finding("wording.overclaim", rule.severity, path, blanked.count("\n", 0, m.start()) + 1,
                                 f'"{shown}" is a strong claim: {rule.why}', rule.hint))
    return found


def _overclaim(ctx: CheckContext) -> list[Finding]:
    tex = sorted(p for p in ctx.files if p.endswith(".tex"))
    found = [finding for path in tex for finding in _file_overclaims(path, ctx.files[path])]
    return sorted(found, key=lambda f: (f.file, f.line))


CLAIM_STATEMENTS = ("we_show", "results_show")  # the overclaim rules that are claim statements
NO_ASSUMPTION = "Your claims never sit next to a stated assumption: no file says what they assume."
NO_ASSUMPTION_HINT = (
    "Say what each claim takes for granted: the setting, the data, the conditions it holds under; a Limitations "
    "paragraph is the usual place."
)


@cache
def load_assumptions() -> tuple[re.Pattern, re.Pattern]:
    """(an assumption in prose, a heading that announces assumptions or limitations), from wording_lists.toml."""
    entry = _lists()["assumptions"]
    return re.compile(entry["pattern"], re.I), re.compile(entry["headings"], re.I)


def _unstated_assumptions(ctx: CheckContext) -> list[Finding]:
    """One finding for the manuscript when its prose states a claim but never an assumption or limitation."""
    claims = [r.pattern for r in load_rules()["overclaim"] if r.id in CLAIM_STATEMENTS]
    in_prose, in_headings = load_assumptions()
    parts = [prose(ctx.files[p]) for p in ctx.files if p.endswith(".tex")]
    if not any(c.search(text) for c in claims for _, text in parts):
        return []
    if any(in_prose.search(text) or in_headings.search(blanked) for blanked, text in parts):
        return []
    return [Finding("wording.unstated_assumptions", "info", None, None, NO_ASSUMPTION, NO_ASSUMPTION_HINT)]


CHECKS = (
    Check("wording.ai_phrase", "cheap", 'Stock AI phrases such as "it is worth noting"', _ai_phrase),
    Check("wording.overclaim", "cheap", "Strong claim words that need evidence", _overclaim),
    Check("wording.unstated_assumptions", "cheap", "Claims with no stated assumption anywhere", _unstated_assumptions),
)
