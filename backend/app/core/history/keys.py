"""A person's private keys (M42.1): making them, signing, checking a signature, and locking a backup.

Private keys live in the local database like an API key. They never go into a response, a log line or a package, so
`Keys` doesn't print itself.
"""

from dataclasses import dataclass, field

import pyrage
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from app.domain import person_id as ids
from app.domain.errors import InvalidInput


@dataclass(frozen=True)
class Keys:
    signing: bytes = field(repr=False)  # an Ed25519 private key
    receiving: str = field(repr=False)  # an age X25519 identity, for files encrypted to this person

    @property
    def person_id(self) -> str:
        verify_key = Ed25519PrivateKey.from_private_bytes(self.signing).public_key().public_bytes_raw()
        return ids.encode(verify_key, str(pyrage.x25519.Identity.from_str(self.receiving).to_public()))


def generate() -> Keys:
    return Keys(Ed25519PrivateKey.generate().private_bytes_raw(), str(pyrage.x25519.Identity.generate()))


def sign(keys: Keys, data: bytes) -> bytes:
    return Ed25519PrivateKey.from_private_bytes(keys.signing).sign(data)


def is_signed_by(person_id: str, data: bytes, signature: bytes) -> bool:
    verify_key, _ = ids.decode(person_id)
    try:
        Ed25519PublicKey.from_public_bytes(verify_key).verify(signature, data)
    except InvalidSignature:
        return False
    return True


def lock(data: bytes, passphrase: str) -> bytes:
    return pyrage.passphrase.encrypt(data, passphrase)


def unlock(data: bytes, passphrase: str) -> bytes:
    try:
        return pyrage.passphrase.decrypt(data, passphrase)
    except pyrage.DecryptError:
        raise InvalidInput("backup_not_opened") from None
