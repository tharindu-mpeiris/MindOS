"""AES-256-GCM envelope encryption for secrets stored in the database."""

from __future__ import annotations

import base64
import os
import struct

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from mindos.shared.application import SealedSecret

_NONCE_BYTES = 12
_VERSION = 1


class EnvelopeCipher:
    """Encrypts each secret with its own data key, and wraps that key with a master key.

    Envelope layout (version 1)::

        [version:1][wrapped-key length:2][nonce:12][wrapped data key][nonce:12][ciphertext]

    Each secret gets a fresh random 256-bit data key, so one leaked data key exposes one
    secret. Rotating the master key re-wraps data keys without re-encrypting the secrets.
    The master key never touches the database; ``key_id`` records which one was used.

    Older master keys can be supplied as ``retired_keys`` so existing rows stay readable
    during a rotation.
    """

    def __init__(
        self,
        master_key_b64: str,
        key_id: str,
        retired_keys: dict[str, str] | None = None,
    ) -> None:
        """Create the cipher.

        Args:
            master_key_b64: The active master key, base64 of exactly 32 random bytes.
            key_id: A label for the active key, stored next to each envelope.
            retired_keys: ``{key_id: base64 key}`` for keys still needed to decrypt.

        Raises:
            ValueError: If any key isn't 32 bytes.
        """
        self._key_id = key_id
        self._keys = {key_id: _decode_key(master_key_b64)}
        for retired_id, retired_b64 in (retired_keys or {}).items():
            self._keys[retired_id] = _decode_key(retired_b64)

    def seal(self, plaintext: str) -> SealedSecret:
        """Encrypt ``plaintext`` with a fresh data key wrapped by the active master key."""
        data_key = AESGCM.generate_key(bit_length=256)
        key_nonce, secret_nonce = os.urandom(_NONCE_BYTES), os.urandom(_NONCE_BYTES)
        wrapped = AESGCM(self._keys[self._key_id]).encrypt(key_nonce, data_key, self._aad())
        ciphertext = AESGCM(data_key).encrypt(secret_nonce, plaintext.encode(), None)
        envelope = (
            struct.pack(">BH", _VERSION, len(wrapped))
            + key_nonce
            + wrapped
            + secret_nonce
            + ciphertext
        )
        return SealedSecret(ciphertext=envelope, key_id=self._key_id)

    def open(self, sealed: SealedSecret) -> str:
        """Decrypt an envelope produced by :meth:`seal`.

        Raises:
            KeyError: If the envelope's master key isn't configured.
            cryptography.exceptions.InvalidTag: If the envelope was tampered with.
        """
        version, wrapped_len = struct.unpack_from(">BH", sealed.ciphertext)
        if version != _VERSION:
            raise ValueError(f"Unsupported envelope version {version}.")
        offset = 3
        key_nonce = sealed.ciphertext[offset : offset + _NONCE_BYTES]
        offset += _NONCE_BYTES
        wrapped = sealed.ciphertext[offset : offset + wrapped_len]
        offset += wrapped_len
        secret_nonce = sealed.ciphertext[offset : offset + _NONCE_BYTES]
        ciphertext = sealed.ciphertext[offset + _NONCE_BYTES :]

        master = self._keys[sealed.key_id]
        data_key = AESGCM(master).decrypt(key_nonce, wrapped, self._aad(sealed.key_id))
        return AESGCM(data_key).decrypt(secret_nonce, ciphertext, None).decode()

    def _aad(self, key_id: str | None = None) -> bytes:
        # Binding the key id into the wrap stops an envelope being replayed under another key.
        return f"mindos:{key_id or self._key_id}".encode()


def _decode_key(value: str) -> bytes:
    message = "SECRETS_MASTER_KEY must be base64 of exactly 32 random bytes (see .env.example)."
    try:
        key = base64.b64decode(value.strip(), validate=True)
    except ValueError as exc:  # binascii.Error derives from ValueError
        raise ValueError(message) from exc
    if len(key) != 32:
        raise ValueError(message)
    return key
