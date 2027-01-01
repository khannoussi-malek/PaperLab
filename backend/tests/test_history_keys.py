"""Signing and the locked backup (M42.1)."""

import pytest

from app.core.history import keys
from app.domain.errors import InvalidInput


def test_a_signature_is_only_valid_for_its_author_and_text():
    a, b = keys.generate(), keys.generate()
    s = keys.sign(a, b"hello")
    assert keys.is_signed_by(a.person_id, b"hello", s)
    assert not keys.is_signed_by(a.person_id, b"hellp", s)
    assert not keys.is_signed_by(b.person_id, b"hello", s)
    assert not keys.is_signed_by(a.person_id, b"hello", b"short")


def test_a_locked_backup_opens_only_with_its_passphrase():
    data = keys.lock(b"secret", "correct horse battery")
    assert b"secret" not in data
    assert keys.unlock(data, "correct horse battery") == b"secret"
    for args in ((data, "wrong"), (b"not a backup", "correct horse battery"), (data[:-5], "correct horse battery")):
        with pytest.raises(InvalidInput, match="backup_not_opened"):
            keys.unlock(*args)


def test_keys_never_print_themselves():
    k = keys.generate()
    for shown in (repr(k), str(k), f"{[k]}"):
        assert k.receiving not in shown and repr(k.signing) not in shown and k.signing.hex() not in shown
