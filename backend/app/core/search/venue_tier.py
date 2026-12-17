"""How respected a paper's venue is (M91): a tier from expert ranking lists, shown with the list's own label. A
ranking prior for ordering hits, never a filter: a great paper can sit in a workshop.

- Conferences: the CORE ranking (A*, A, B, C), matched by title or acronym.
- Journals and book series: OpenAlex's `listed_in` — Finland's JUFO, Norway's list, CCF, ABDC, FT50. Expert panels
  set these per field, so a Q1 in nursing is not compared with a Q1 in computing; a journal on none of them (most
  predatory ones) stays unranked. Citation rates were rejected: a predatory journal measured 3.16 two-year mean
  citedness against a real testing journal's 1.96 (2026-12-17).

Tiers: 1 top, 2 strong, 3 peer-reviewed, 4 not peer-reviewed (preprint, thesis), 5 unranked or no venue. Pure.
"""

import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from app.domain.source_types import PREPRINT_SERVERS

NOT_REVIEWED = 4
UNRANKED = 5
CORE_TIERS = {"A*": 1, "A": 2, "B": 3, "C": 3}
LIST_TIERS = {
    "jufo-3": (1, "JUFO 3"), "ccf-a": (1, "CCF A"), "abdc-a-star": (1, "ABDC A*"), "ft50": (1, "FT50"),
    "jufo-2": (2, "JUFO 2"), "norway-2": (2, "Norway level 2"), "ccf-b": (2, "CCF B"), "abdc-a": (2, "ABDC A"),
    "jufo-1": (3, "JUFO 1"), "norway-1": (3, "Norway level 1"), "ccf-c": (3, "CCF C"), "abdc-b": (3, "ABDC B"),
    "abdc-c": (3, "ABDC C"),
}  # fmt: skip
LISTS = tuple(LIST_TIERS)

_ORG_WORDS = {"acm", "ieee", "ifip", "sigsoft", "sigchi", "sigplan", "proceedings", "proc", "intl"}
_NUMBERED = re.compile(r"^\d+(st|nd|rd|th)?$")
_ACRONYM = re.compile(r"[A-Z][A-Z0-9&+/-]{2,}")
_NOT_ACRONYMS = {"ACM", "IEEE", "IFIP", "LNCS", "CEUR"}
_SATELLITE = re.compile(r"\b(workshops?|companion|doctoral|adjunct|extended abstracts|posters?|demos?)\b", re.I)


@dataclass(frozen=True)
class Rank:
    tier: int
    label: str


@dataclass(frozen=True)
class VenueIndex:
    names: dict[str, Rank]
    acronyms: dict[str, Rank]


Entry = tuple[str, str, Rank]  # (kind: "name" | "acronym", key, rank)


def normal(name: str) -> str:
    """Lowercase ASCII words: accents, punctuation and a leading "the" gone, & spelled out."""
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    words = re.sub(r"[^a-z0-9]+", " ", ascii_name.lower().replace("&", " and ")).split()
    return " ".join(words[1:] if words[:1] == ["the"] else words)


def conference_key(name: str) -> str:
    """A proceedings title reduced to its series: no years, edition numbers, "Proceedings of", ACM/IEEE or acronym
    in parentheses. "Proceedings of the 2007 international symposium on Software testing and analysis" and CORE's
    "International Symposium on Software Testing and Analysis" give the same key."""
    words = normal(re.sub(r"\([^)]*\)", " ", name)).split()
    kept = [w for w in words if w not in _ORG_WORDS and not _NUMBERED.match(w)]
    while kept[:1] in (["of"], ["the"]):
        kept = kept[1:]
    return " ".join(kept)


def core_entries(rows: Iterable[list[str]]) -> list[Entry]:
    """CORE portal CSV rows (id, title, acronym, edition, rank, ...): ranked ones only."""
    entries = []
    for row in rows:
        if len(row) < 5 or row[4] not in CORE_TIERS:
            continue
        rank = Rank(CORE_TIERS[row[4]], f"CORE {row[4]}")
        entries.append(("name", conference_key(row[1]), rank))
        if len(row[2]) >= 3:
            entries.append(("acronym", row[2].upper(), rank))
    return entries


def openalex_entries(sources: Iterable[Mapping[str, Any]]) -> list[Entry]:
    """OpenAlex sources: each name and alternate title, at the best tier among its lists."""
    entries = []
    for source in sources:
        ranks = [LIST_TIERS[name] for name in source.get("listed_in") or () if name in LIST_TIERS]
        if not ranks:
            continue
        rank = Rank(*min(ranks))
        for title in [source.get("display_name"), *(source.get("alternate_titles") or ())]:
            if title and normal(title):
                entries.append(("name", normal(title), rank))
    return entries


def build_index(entries: Iterable[Entry]) -> VenueIndex:
    """Same key twice (two CORE "FSE"s, a journal's old title): the better tier wins."""
    tables: dict[str, dict[str, Rank]] = {"name": {}, "acronym": {}}
    for kind, key, rank in entries:
        held = tables[kind].get(key)
        if key and (held is None or (rank.tier, rank.label) < (held.tier, held.label)):
            tables[kind][key] = rank
    return VenueIndex(tables["name"], tables["acronym"])


def _acronym_rank(index: VenueIndex, venue: str) -> tuple[str, Rank] | None:
    for token in _ACRONYM.findall(venue):
        for part in [token, *re.split(r"[/-]", token)]:
            if part not in _NOT_ACRONYMS and part in index.acronyms:
                return part, index.acronyms[part]
    return None


def _ranked(index: VenueIndex, venue: str, journal: bool) -> Rank | None:
    found = index.names.get(normal(venue))
    if found:
        return found
    named = index.names.get(conference_key(venue))
    # a journal's own abbreviation can spell a conference's acronym: journals match by name only
    acronym = None if journal else _acronym_rank(index, venue)
    rank = named or (acronym[1] if acronym else None)
    if rank and _SATELLITE.search(venue):
        name = acronym[0] if acronym else "Conference"
        return Rank(max(rank.tier, 3), f"{name} workshop or companion")
    return rank


def rank_of(index: VenueIndex, venue: str | None, source_type: str | None) -> Rank:
    """The venue's tier. Pass the published venue when a preprint has one: it ranks by where it was published."""
    name = (venue or "").strip()
    server = bool(name) and bool(PREPRINT_SERVERS.search(name))
    if name and not server:
        found = _ranked(index, name, source_type == "journal_article")
        if found:
            return found
    if source_type == "thesis":
        return Rank(NOT_REVIEWED, "Thesis")
    if source_type == "preprint" or server:
        return Rank(NOT_REVIEWED, "Preprint")
    return Rank(UNRANKED, "Unranked venue" if name else "No venue")
