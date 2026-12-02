"""Technical ports shared by every module: caching, rate limiting, secrets and identity.

Each is a ``Protocol`` with one infrastructure implementation, so handlers depend on what
they need rather than on Redis, a crypto library or a JWT package.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Protocol
from uuid import UUID


class Cache(Protocol):
    """A typed key-value store with expiry.

    Values are serialised by type, so a reader gets back the same type the writer stored.
    Also used for single-use values (sign-in state, exchange codes) through :meth:`take`.
    """

    async def get[T](self, key: str, type_: type[T]) -> T | None:
        """Read a value.

        Args:
            key: The cache key.
            type_: The type to deserialise into.

        Returns:
            The value, or ``None`` if missing or expired.
        """
        ...

    async def set(self, key: str, value: object, ttl: timedelta) -> None:
        """Write a value that expires after ``ttl``.

        Args:
            key: The cache key.
            value: Any JSON-serialisable value or Pydantic model.
            ttl: How long it lives.
        """
        ...

    async def take[T](self, key: str, type_: type[T]) -> T | None:
        """Read and delete a value atomically, so it can be used only once.

        Args:
            key: The cache key.
            type_: The type to deserialise into.

        Returns:
            The value if it was still there, otherwise ``None``.
        """
        ...

    async def delete(self, key: str) -> None:
        """Remove a value if present.

        Args:
            key: The cache key.
        """
        ...


@dataclass(frozen=True, slots=True)
class RateLimitDecision:
    """Whether a request may proceed.

    Attributes:
        allowed: ``True`` when within the limit.
        retry_after_seconds: Seconds until the window resets (0 when allowed).
    """

    allowed: bool
    retry_after_seconds: int


class RateLimiter(Protocol):
    """Counts requests per key in fixed windows."""

    async def hit(self, key: str, limit: int, window: timedelta) -> RateLimitDecision:
        """Record one request and decide whether it is allowed.

        Args:
            key: What is being limited, such as ``"voice.start:<user id>"``.
            limit: Requests allowed per window.
            window: The window length.

        Returns:
            The decision, with an accurate retry interval when refused.
        """
        ...


@dataclass(frozen=True, slots=True)
class SealedSecret:
    """A secret in encrypted form, safe to store.

    Attributes:
        ciphertext: The envelope (wrapped data key, nonces and encrypted secret).
        key_id: Which master key wrapped the data key, so keys can be rotated.
    """

    ciphertext: bytes
    key_id: str


class SecretCipher(Protocol):
    """Encrypts secrets for storage and decrypts them for use."""

    def seal(self, plaintext: str) -> SealedSecret:
        """Encrypt a secret.

        Args:
            plaintext: The secret, such as a provider API key.

        Returns:
            Its sealed form.
        """
        ...

    def open(self, sealed: SealedSecret) -> str:
        """Decrypt a sealed secret.

        Args:
            sealed: A value produced by :meth:`seal`.

        Returns:
            The plaintext. Keep it in memory only, and never log it.
        """
        ...


@dataclass(frozen=True, slots=True)
class CurrentUser:
    """The signed-in caller, taken from a verified access token.

    Attributes:
        user_id: The user's id.
        session_id: The sign-in session the token belongs to (used by sign-out).
        display_name: The name to address the user by, if known.
    """

    user_id: UUID
    session_id: UUID
    display_name: str | None


class AccessTokenVerifier(Protocol):
    """Turns a bearer token into a :class:`CurrentUser`. Implemented by the identity module."""

    def verify(self, token: str) -> CurrentUser | None:
        """Check a token's signature, expiry and claims.

        Args:
            token: The raw bearer token.

        Returns:
            The caller, or ``None`` if the token is invalid or expired.
        """
        ...
