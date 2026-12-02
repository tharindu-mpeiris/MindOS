"""A sign-in session: one rotating refresh-token family."""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from mindos.modules.identity.domain.errors import IdentityErrors
from mindos.shared.domain import AggregateRoot, DomainEvent, Result


@dataclass(frozen=True, slots=True, kw_only=True)
class RefreshTokenReused(DomainEvent):
    """A refresh token was presented after it had been rotated: probably stolen."""

    session_id: UUID
    user_id: UUID


class UserSession(AggregateRoot[UUID]):
    """One device's sign-in, kept alive by rotating refresh tokens.

    Only SHA-256 hashes of tokens are stored. Each refresh replaces the token, and the
    previous hash is kept for one rotation. Presenting it again means someone else holds a
    copy, so the whole session is revoked (refresh-token reuse detection).

    Attributes:
        user_id: The signed-in user.
        token_hash: Hash of the current refresh token.
        previous_token_hash: Hash of the token it replaced, for reuse detection.
        created_at: When the user signed in.
        expires_at: When the session ends unless refreshed.
        last_seen_at: The last successful refresh.
        revoked_at: When it was ended early, if it was.
        revoked_reason: Why: ``signed_out`` or ``token_reused``.
    """

    user_id: UUID
    token_hash: bytes
    previous_token_hash: bytes | None
    created_at: datetime
    expires_at: datetime
    last_seen_at: datetime
    revoked_at: datetime | None
    revoked_reason: str | None

    def __init__(
        self,
        id: UUID,  # noqa: A002
        user_id: UUID,
        token_hash: bytes,
        created_at: datetime,
        expires_at: datetime,
    ) -> None:
        super().__init__(id)
        self.user_id = user_id
        self.token_hash = token_hash
        self.previous_token_hash = None
        self.created_at = created_at
        self.expires_at = expires_at
        self.last_seen_at = created_at
        self.revoked_at = None
        self.revoked_reason = None

    @classmethod
    def start(
        cls,
        *,
        session_id: UUID | None = None,
        user_id: UUID,
        token_hash: bytes,
        now: datetime,
        lifetime: timedelta,
    ) -> UserSession:
        """Begin a session.

        Args:
            session_id: Pre-allocated id (embedded in the refresh token), or ``None``.
            user_id: The user signing in.
            token_hash: Hash of the first refresh token.
            now: Current instant.
            lifetime: How long the session lives without a refresh.

        Returns:
            The session.
        """
        return cls(session_id or uuid4(), user_id, token_hash, now, now + lifetime)

    def is_active(self, now: datetime) -> bool:
        """Whether the session can still be refreshed."""
        return self.revoked_at is None and now < self.expires_at

    def rotate(
        self, *, presented_hash: bytes, new_hash: bytes, now: datetime, lifetime: timedelta
    ) -> Result[None]:
        """Swap the presented refresh token for a new one.

        Args:
            presented_hash: Hash of the token the client sent.
            new_hash: Hash of its replacement.
            now: Current instant.
            lifetime: Sliding lifetime from now.

        Returns:
            Success, or :attr:`IdentityErrors.SESSION_REVOKED` when the token was already
            rotated (the session is revoked as a side effect), or
            :attr:`IdentityErrors.SESSION_INVALID` when unknown or expired.
        """
        if not self.is_active(now):
            return Result.fail(IdentityErrors.SESSION_INVALID)
        if self.previous_token_hash is not None and hmac.compare_digest(
            presented_hash, self.previous_token_hash
        ):
            self.revoke("token_reused", now)
            self._raise(
                RefreshTokenReused(session_id=self.id, user_id=self.user_id, occurred_at=now)
            )
            return Result.fail(IdentityErrors.SESSION_REVOKED)
        if not hmac.compare_digest(presented_hash, self.token_hash):
            return Result.fail(IdentityErrors.SESSION_INVALID)

        self.previous_token_hash = self.token_hash
        self.token_hash = new_hash
        self.last_seen_at = now
        self.expires_at = now + lifetime
        return Result.ok(None)

    def revoke(self, reason: str, now: datetime) -> None:
        """End the session. Revoking twice keeps the first reason.

        Args:
            reason: ``signed_out`` or ``token_reused``.
            now: Current instant.
        """
        if self.revoked_at is None:
            self.revoked_at = now
            self.revoked_reason = reason
