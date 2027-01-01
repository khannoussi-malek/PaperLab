"""A person's ID as text (M42.1): their two public keys plus a checksum, and a short form for people to compare."""

import base64
import binascii
import hashlib
import re

from app.domain.errors import InvalidInput

PREFIX = "PL1"
KEY_BYTES = 32  # an Ed25519 public key
CHECKSUM_BYTES = 4
SHORT_BYTES = 10
# An age X25519 recipient: "age1" and 58 characters of its alphabet.
_ID = re.compile(rf"{PREFIX}-([A-Z2-7]{{58}})-(age1[02-9ac-hj-np-z]{{58}})")


def _checksum(verify_key: bytes, recipient: str) -> bytes:
    return hashlib.sha256(verify_key + recipient.encode()).digest()[:CHECKSUM_BYTES]


def _base32(data: bytes) -> str:
    return base64.b32encode(data).decode().rstrip("=")


def encode(verify_key: bytes, recipient: str) -> str:
    return f"{PREFIX}-{_base32(verify_key + _checksum(verify_key, recipient))}-{recipient}"


def decode(text: str) -> tuple[bytes, str]:
    """The signing and receiving public keys in an ID. A mistyped, cut or short one is refused."""
    match = _ID.fullmatch(text.strip())
    if match is None:
        raise InvalidInput("bad_person_id")
    try:
        data = base64.b32decode(match[1] + "=" * (-len(match[1]) % 8))
    except binascii.Error:
        raise InvalidInput("bad_person_id") from None
    verify_key, recipient = data[:KEY_BYTES], match[2]
    # Encoding again also refuses a changed last character whose spare bits the decoder would ignore.
    if encode(verify_key, recipient) != text.strip():
        raise InvalidInput("bad_person_id")
    return verify_key, recipient


def short(person_id: str) -> str:
    """For comparing by eye or by voice. Never accepted in place of the ID: a short code can be forged."""
    code = _base32(hashlib.sha256(person_id.encode()).digest()[:SHORT_BYTES])
    return "PL-" + "-".join(code[i : i + 4] for i in range(0, len(code), 4))
