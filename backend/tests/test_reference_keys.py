# ruff: noqa: F811 (library, a fixture from test_reference_page, is taken as an argument)
"""The References page's key authors and venues: who and where the scope's papers keep citing (M86). Authors count
by Semantic Scholar author id, never by name, so two spellings of one person are one row."""

import pytest
from test_reference_page import add_papers, add_ref, add_workspace, library, link  # noqa: F401

from app.core.citations import reference_listing

pytestmark = [pytest.mark.anyio, pytest.mark.xdist_group("references")]

RADFORD = {"id": "1", "name": "Alec Radford"}
RADFORD_SHORT = {"id": "1", "name": "A. Radford"}
AMODEI = {"id": "2", "name": "Dario Amodei"}


async def page(session, workspace=None):
    return await reference_listing.library_listing(session, workspace_id=workspace)


def authors(result) -> list[tuple[str, str, int, int]]:
    return [(a.id, a.name, a.papers, a.works) for a in result.key_authors]


def venues(result) -> list[tuple[str, int, int]]:
    return [(v.name, v.papers, v.works) for v in result.key_venues]


async def test_an_author_cited_by_two_papers_through_two_works_is_key_whatever_the_spelling(library):
    first, second = await add_papers(library, "First", "Second")
    await link(library, await add_ref(library, "GPT-2", s2_authors=[RADFORD, AMODEI]), first)
    await link(library, await add_ref(library, "GPT-3", s2_authors=[RADFORD_SHORT, AMODEI]), second)
    await link(library, await add_ref(library, "CLIP", s2_authors=[RADFORD]), second)

    assert authors(await page(library)) == [("1", "Alec Radford", 2, 3), ("2", "Dario Amodei", 2, 2)]


async def test_one_paper_or_one_work_is_not_enough(library):
    first, second = await add_papers(library, "First", "Second")
    big_team = await add_ref(library, "One big-team work", s2_authors=[RADFORD])
    await link(library, big_team, first, second)  # two papers, one work
    await link(library, await add_ref(library, "Twice by one paper", s2_authors=[AMODEI]), first)
    await link(library, await add_ref(library, "And again", s2_authors=[AMODEI]), first)  # two works, one paper

    assert authors(await page(library)) == []


async def test_a_citing_work_is_not_a_bibliography_entry(library):
    first, second = await add_papers(library, "First", "Second")
    await link(library, await add_ref(library, "Follow-up", s2_authors=[RADFORD]), first, direction="cited_by")
    await link(library, await add_ref(library, "Another", s2_authors=[RADFORD]), second, direction="cited_by")

    assert authors(await page(library)) == []


async def test_a_workspace_counts_only_its_own_papers(library):
    first, second, third = await add_papers(library, "First", "Second", "Third")
    await link(library, await add_ref(library, "W1", s2_authors=[RADFORD], venue="ICML"), first)
    await link(library, await add_ref(library, "W2", s2_authors=[RADFORD], venue="ICML"), second)
    workspace = await add_workspace(library, first, third)

    result = await page(library, workspace)

    assert (authors(result), venues(result)) == ([], [])
    assert venues(await page(library)) == [("ICML", 2, 2)]


async def test_a_venue_prefers_the_published_one_and_preprint_servers_never_count(library):
    first, second = await add_papers(library, "First", "Second")
    await link(library, await add_ref(library, "P1", venue="arXiv.org"), first)
    await link(library, await add_ref(library, "P2", venue="ArXiv"), second)
    await link(library, await add_ref(library, "P3", venue="bioRxiv"), first, second)
    await link(library, await add_ref(library, "J1", venue="arXiv.org", published_venue="NeurIPS"), first)
    await link(library, await add_ref(library, "J2", venue="NeurIPS"), second)
    await link(library, await add_ref(library, "J3", venue="ACL"), first)

    assert venues(await page(library)) == [("NeurIPS", 2, 2)]


async def test_each_list_stops_at_its_limit_ranked_by_papers_then_works(library):
    first, second, third = await add_papers(library, "First", "Second", "Third")
    for i in range(reference_listing.KEY_LIMIT + 1):
        await link(library, await add_ref(library, f"A{i}", venue=f"Venue {i:02d}"), first)
        await link(library, await add_ref(library, f"B{i}", venue=f"Venue {i:02d}"), second)
    await link(library, await add_ref(library, "C", venue="Venue 05"), third)

    result = venues(await page(library))

    assert len(result) == reference_listing.KEY_LIMIT
    assert result[0] == ("Venue 05", 3, 3)
    assert result[1] == ("Venue 00", 2, 2)


async def test_the_page_answers_each_key_author_and_venue_with_its_counts(client, library):
    first, second = await add_papers(library, "First", "Second")
    await link(library, await add_ref(library, "GPT-2", s2_authors=[RADFORD], venue="NeurIPS"), first)
    await link(library, await add_ref(library, "CLIP", s2_authors=[RADFORD], venue="NeurIPS"), second)

    page = (await client.get("/api/references")).json()

    assert page["key_authors"] == [{"id": "1", "name": "Alec Radford", "papers": 2, "works": 2}]
    assert page["key_venues"] == [{"name": "NeurIPS", "papers": 2, "works": 2}]
