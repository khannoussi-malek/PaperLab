"""The local person's profile (M42.1)."""

from typing import get_args

import pytest

from app.core.history import people
from app.domain.errors import InvalidInput
from app.schemas.profile import CardStyle

pytestmark = pytest.mark.anyio


async def test_the_profile_keeps_what_is_not_sent(session):
    await people.update_profile(session, {"name": " Malek ", "field": "SE"})
    me = await people.update_profile(session, {"field": None, "card_style": "first_page"})
    assert (me.name, me.field, me.card_style) == ("Malek", None, "first_page")


@pytest.mark.parametrize(
    "sent, kept",
    [
        ({"name": "Ana\n  María\x00\t Díaz"}, "Ana María Díaz"),
        ({"name": "مالك خنوسي"}, "مالك خنوسي"),
        ({"name": "  \n "}, None),
        ({"orcid": "https://orcid.org/0000-0002-1825-0097"}, "0000-0002-1825-0097"),
        ({"orcid": "0000-0002-1694-233x"}, "0000-0002-1694-233X"),
        ({"orcid": ""}, None),
    ],
)
async def test_what_is_typed_is_tidied(session, sent, kept):
    me = await people.update_profile(session, sent)
    assert getattr(me, *sent) == kept


@pytest.mark.parametrize(
    "bad",
    [
        {"name": "x" * 121}, {"affiliation": "x" * 161}, {"field": "x" * 121}, {"card_style": "neon"},
        {"card_style": None}, {"orcid": "0000-0002-1825-0098"}, {"orcid": "me"}, {"person_id": "PL1-x"},
        {"is_self": False}, {"replaced_by": None},
    ],
)
async def test_a_bad_profile_is_refused_and_nothing_changes(session, bad):
    before = (await people.me(session)).name
    with pytest.raises(InvalidInput):
        await people.update_profile(session, {"name": "New", **bad})
    assert (await people.me(session)).name == before


async def test_my_keys_are_the_ones_behind_my_id(session):
    assert (await people.my_keys(session)).person_id == (await people.me(session)).person_id


@pytest.mark.parametrize(
    "style", ["index_card", "reading_pattern", "first_page", "blueprint", "book_cover", "citation_graph"]
)
async def test_every_card_style_can_be_saved(session, style):
    assert (await people.update_profile(session, {"card_style": style})).card_style == style


def test_the_api_offers_the_styles_the_library_accepts():
    assert get_args(CardStyle) == people.CARD_STYLES
