"""M91: a paper's venue tier from expert ranking lists (CORE for conferences, OpenAlex `listed_in` for journals)."""

from app.core.search.venue_tier import (
    Rank,
    build_index,
    core_entries,
    openalex_entries,
    rank_of,
)

CORE_ROWS = [
    ["1209", "International Conference on Software Engineering", "ICSE", "CORE2023", "A*", "Yes", "4612", "", ""],
    ["1412", "International Symposium on Software Testing and Analysis", "ISSTA", "CORE2023", "A", "Yes", "", "", ""],
    [
        "1053",
        "International Conference on Human Factors in Computing Systems",
        "CHI",
        "CORE2023",
        "A*",
        "Yes",
        "",
        "",
        "",
    ],
    ["355", "Conference on Agile Software Development", "XP", "CORE2023", "B", "Yes", "", "", ""],
    [
        "52",
        "ACM International Conference on the Foundations of Software Engineering (was ESEC/FSE, changed 2024)",
        "FSE",
        "CORE2023",
        "A*",
        "Yes",
        "",
        "",
        "",
    ],
    [
        "1475",
        "International Workshop on Fast Software Encryption",
        "FSE",
        "CORE2023",
        "Journal Published",
        "Yes",
        "",
        "",
        "",
    ],
    ["9", "Some National Meeting", "SNM", "CORE2023", "National: USA", "Yes", "", "", ""],
]
OPENALEX_SOURCES = [
    {
        "display_name": "IEEE Transactions on Software Engineering",
        "alternate_titles": ["IEEE Trans. Softw. Eng."],
        "type": "journal",
        "listed_in": ["ccf-a", "cwts-core", "jufo-3", "norway-2"],
    },
    {
        "display_name": "Software Testing Verification and Reliability",
        "alternate_titles": [],
        "type": "journal",
        "listed_in": ["ccf-b", "cwts-core", "jufo-1", "norway-1"],
    },
    {
        "display_name": "Creativity Research Journal",
        "alternate_titles": [],
        "type": "journal",
        "listed_in": ["jufo-1", "norway-1"],
    },
    {
        "display_name": "Journal of Business Research",
        "alternate_titles": [],
        "type": "journal",
        "listed_in": ["abdc-a-star", "jufo-2"],
    },
]
INDEX = build_index([*core_entries(CORE_ROWS), *openalex_entries(OPENALEX_SOURCES)])


def test_journals_take_their_best_list():
    assert rank_of(INDEX, "IEEE Transactions on Software Engineering", "journal_article") == Rank(1, "CCF A")
    assert rank_of(INDEX, "Journal of Business Research", "journal_article") == Rank(1, "ABDC A*")
    assert rank_of(INDEX, "Creativity Research Journal", "journal_article") == Rank(3, "JUFO 1")


def test_journal_names_match_despite_punctuation_and_alternate_titles():
    assert rank_of(INDEX, "Software Testing, Verification and Reliability", None).tier == 2
    assert rank_of(INDEX, "IEEE Trans. Softw. Eng.", None).tier == 1


def test_conference_proceedings_match_the_core_title():
    rank = rank_of(
        INDEX, "Proceedings of the 2007 international symposium on Software testing and analysis", "proceedings"
    )
    assert rank == Rank(2, "CORE A")
    assert rank_of(INDEX, "2024 IEEE/ACM 46th International Conference on Software Engineering (ICSE)", None).tier == 1


def test_conference_acronyms_match_and_satellites_drop_to_peer_reviewed():
    assert rank_of(INDEX, "ICSE '24: Proceedings of the IEEE/ACM 46th Intl. Conf.", None) == Rank(1, "CORE A*")
    assert rank_of(INDEX, "Proceedings of ESEC/FSE 2023", None) == Rank(1, "CORE A*")  # the ranked FSE wins
    assert rank_of(INDEX, "Extended Abstracts of the CHI Conference 2024", None) == Rank(3, "CHI workshop or companion")
    assert rank_of(INDEX, "ICSE-Companion 2024", None).tier == 3


def test_unreviewed_and_unranked():
    assert rank_of(INDEX, "arXiv (Cornell University)", None) == Rank(4, "Preprint")
    assert rank_of(INDEX, None, "preprint") == Rank(4, "Preprint")
    assert rank_of(INDEX, "KTH DiVA", "thesis") == Rank(4, "Thesis")
    predatory = "International Journal of Information technology and Computer Engineering"
    assert rank_of(INDEX, predatory, "journal_article") == Rank(5, "Unranked venue")
    assert rank_of(INDEX, None, None) == Rank(5, "No venue")
    assert rank_of(INDEX, "Some National Meeting", None).tier == 5  # national/unranked CORE entries carry no tier


def test_a_published_preprint_ranks_by_its_venue():
    assert rank_of(INDEX, "International Conference on Software Engineering", "preprint").tier == 1


def test_a_journal_never_takes_a_conference_tier_from_an_acronym():
    assert rank_of(INDEX, "Journal of Things (ICSE Letters)", "journal_article") == Rank(5, "Unranked venue")
