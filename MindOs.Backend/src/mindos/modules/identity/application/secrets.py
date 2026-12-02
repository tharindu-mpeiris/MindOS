"""Random tokens, hashes and PKCE: the small cryptographic helpers sign-in needs.

Standard library only. Kept together so every token in the module is generated and
compared the same way.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from dataclasses import dataclass
from uuid import UUID


def random_token(byte_count: int = 32) -> str:
    """Return a URL-safe random token with ``byte_count`` bytes of entropy."""
    return secrets.token_urlsafe(byte_count)


def sha256(value: str) -> bytes:
    """Return the SHA-256 digest of a string. Used to store tokens without storing them."""
    return hashlib.sha256(value.encode()).digest()


def pkce_challenge(verifier: str) -> str:
    """Return the RFC 7636 S256 challenge for a code verifier."""
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def pkce_matches(verifier: str, challenge: str) -> bool:
    """Check a verifier against a stored challenge in constant time."""
    return hmac.compare_digest(pkce_challenge(verifier), challenge)


@dataclass(frozen=True, slots=True)
class RefreshToken:
    """A refresh token as ``<session id>.<secret>``.

    The session id lets the server find the session by primary key; only the secret's hash
    is stored, so a database leak yields no usable tokens.
    """

    session_id: UUID
    secret: str

    @classmethod
    def new(cls, session_id: UUID) -> RefreshToken:
        """Create a token for a session."""
        return cls(session_id, random_token())

    @classmethod
    def parse(cls, raw: str) -> RefreshToken | None:
        """Parse a token string; ``None`` if malformed."""
        session_part, _, secret = raw.partition(".")
        try:
            return cls(UUID(session_part), secret) if secret else None
        except ValueError:
            return None

    @property
    def secret_hash(self) -> bytes:
        """The value stored on the session."""
        return sha256(self.secret)

    def __str__(self) -> str:
        return f"{self.session_id}.{self.secret}"
