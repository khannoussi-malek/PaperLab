"""Does a search hit mention every part of the search (M91)? Sources match any word, often in full text, so a 3-word
query brought back cardiac imaging papers; this check says which hits actually talk about the whole query.

A query is groups that must all appear; a group holds alternatives (`OR`); an alternative is a phrase (quoted, or
one word). Words match by a crude stem, so creativity ~ creative and testing ~ tests. Pure, no I/O.
"""

import re

from app.core.search.screening_rank import tokens

Phrase = tuple[str, ...]
Query = tuple[tuple[Phrase, ...], ...]

_PART = re.compile(r'"([^"]*)"|(\S+)')
# ponytail: a suffix list, not a real stemmer; swap in Snowball if a language other than English needs it
_SUFFIXES = ("ities", "ity", "ings", "ing", "ers", "er", "ions", "ion", "es", "ed", "ly", "s")
_MIN_PREFIX = 4


def stem(word: str) -> str:
    for suffix in _SUFFIXES:
        if word.endswith(suffix) and len(word) - len(suffix) >= _MIN_PREFIX:
            return word[: -len(suffix)]
    return word


def parse(query: str) -> Query:
    """`(a OR b) "c d" e` → ((a, b), ("c d"), (e)). AND is implied; parentheses only group; stop words drop out."""
    groups: list[tuple[Phrase, ...]] = []
    join = False
    for quoted, word in _PART.findall(query.replace("(", " ").replace(")", " ")):
        if word in ("OR", "AND"):
            join = word == "OR" and bool(groups)
            continue
        phrase = tuple(stem(token) for token in tokens(quoted or word))
        if not phrase:
            continue
        if join:
            groups[-1] = (*groups[-1], phrase)
        else:
            groups.append((phrase,))
        join = False
    return tuple(groups)


def _same(text_stem: str, query_stem: str) -> bool:
    short, long = sorted((text_stem, query_stem), key=len)
    return text_stem == query_stem or (len(short) >= _MIN_PREFIX and long.startswith(short))


def _has(stems: list[str], phrase: Phrase) -> bool:
    width = len(phrase)
    return any(
        all(_same(stems[start + i], part) for i, part in enumerate(phrase)) for start in range(len(stems) - width + 1)
    )


def matches(query: Query, text: str) -> bool:
    """True when every group has an alternative in `text`. An empty query matches everything."""
    if not query:
        return True
    stems = [stem(token) for token in tokens(text)]
    return all(any(_has(stems, phrase) for phrase in group) for group in query)
