"""M91: does a hit mention every part of the search? Quotes keep a phrase, OR gives alternatives."""

from app.core.search.query_match import matches, parse

CARDIAC = "Cardiac positron emission tomography. ... computer software ... patients with nondiagnostic tests"
SCRUM = "Exploratory Software Testing in Scrum. A software testing approach that emphasises creativity"
LOAD = "Load testing software using deterministic state testing"


def test_every_word_must_appear_in_some_form():
    query = parse("creativity software testing")
    assert matches(query, SCRUM)
    assert not matches(query, LOAD)  # never mentions creativity
    assert matches(query, "Creative testers and the software they test")  # creative ~ creativity, test ~ testing


def test_quotes_keep_a_phrase_together():
    query = parse('"software testing" creativity')
    assert matches(query, SCRUM)
    assert not matches(query, CARDIAC + " creative")  # software and tests, but never "software testing"


def test_or_gives_alternatives_and_parentheses_are_grouping_only():
    query = parse("(creativity OR ideation) testing")
    assert matches(query, "Ideation sessions for test design")
    assert not matches(query, LOAD)


def test_stop_words_and_empty_queries():
    assert parse("creativity in the testing") == parse("creativity testing")
    assert matches(parse(""), "anything")
    assert matches(parse("the of"), "anything")


def test_developers_matches_development_by_prefix():
    assert matches(parse("developers"), "Software development teams")


def test_a_longer_word_that_only_starts_the_same_is_not_a_match():
    assert not matches(parse("data mining"), "Database mining at scale")
    assert not matches(parse("system"), "A systematic review")
    assert matches(parse("game design"), "Designing games")
