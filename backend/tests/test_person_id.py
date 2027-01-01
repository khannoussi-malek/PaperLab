"""The text form of a person's ID (M42.1)."""

import re

import pytest

from app.core.history import keys
from app.domain import person_id
from app.domain.errors import InvalidInput


def test_an_id_reads_back():
    k = keys.generate()
    assert k.person_id.startswith("PL1-") and len(k.person_id) == 125
    verify_key, recipient = person_id.decode(f"  {k.person_id}\n")  # as pasted
    assert person_id.encode(verify_key, recipient) == k.person_id


def test_one_changed_character_is_refused():
    good = keys.generate().person_id
    for i in range(len(good)):
        bad = good[:i] + ("A" if good[i] != "A" else "B") + good[i + 1 :]
        with pytest.raises(InvalidInput, match="bad_person_id"):
            person_id.decode(bad)


def test_a_changed_checksum_letter_is_refused():
    # The characters above leave the alphabet of the second half; these stay inside both alphabets.
    good = keys.generate().person_id
    for i in range(4, len(good)):
        for letter in "2Q" if i < 62 else "2q":
            bad = good[:i] + letter + good[i + 1 :]
            if bad != good:
                with pytest.raises(InvalidInput, match="bad_person_id"):
                    person_id.decode(bad)


def test_the_short_form_is_not_an_id():
    s = person_id.short(keys.generate().person_id)
    assert re.fullmatch(r"PL(-[A-Z2-7]{4}){4}", s)
    with pytest.raises(InvalidInput, match="bad_person_id"):
        person_id.decode(s)
