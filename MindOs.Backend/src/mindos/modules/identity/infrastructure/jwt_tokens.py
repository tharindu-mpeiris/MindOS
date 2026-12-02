"""Signs and verifies MindOS access tokens."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import UUID

import jwt

from mindos.modules.identity.application.ports import IssuedAccessToken
from mindos.shared.application import CurrentUser
from mindos.shared.domain import Clock

_AUDIENCE = "mindos-desktop"
_ALGORITHM = "HS256"


class JwtAccessTokens:
    """Issues and checks HS256 access tokens.

    Implements both :class:`~mindos.modules.identity.application.ports.AccessTokenIssuer`
    and :class:`~mindos.shared.application.AccessTokenVerifier`, so signing and checking
    can't disagree about claims, issuer or audience. Verification is local (no database),
    which is what makes the short lifetime necessary.
    """

    def __init__(self, signing_key: str, issuer: str, lifetime: timedelta, clock: Clock) -> None:
        """Create the token service.

        Args:
            signing_key: HMAC key, at least 32 random bytes.
            issuer: The ``iss`` claim, normally the backend's public URL.
            lifetime: How long a token is valid.
            clock: Current time.

        Raises:
            ValueError: If the key is shorter than 32 characters.
        """
        if len(signing_key) < 32:
            raise ValueError("AUTH_SIGNING_KEY must be at least 32 characters.")
        self._key = signing_key
        self._issuer = issuer
        self._lifetime = lifetime
        self._clock = clock

    def issue(
        self, *, user_id: UUID, session_id: UUID, display_name: str | None
    ) -> IssuedAccessToken:
        """Sign an access token for a session."""
        now = self._clock.now()
        expires_at = now + self._lifetime
        claims: dict[str, Any] = {
            "iss": self._issuer,
            "aud": _AUDIENCE,
            "sub": str(user_id),
            "sid": str(session_id),
            "iat": int(now.timestamp()),
            "exp": int(expires_at.timestamp()),
        }
        if display_name:
            claims["name"] = display_name
        return IssuedAccessToken(jwt.encode(claims, self._key, algorithm=_ALGORITHM), expires_at)

    def verify(self, token: str) -> CurrentUser | None:
        """Return the caller for a valid token, otherwise ``None``."""
        try:
            claims = jwt.decode(
                token,
                self._key,
                algorithms=[_ALGORITHM],
                audience=_AUDIENCE,
                issuer=self._issuer,
                options={"require": ["exp", "sub", "sid"]},
            )
            return CurrentUser(
                user_id=UUID(claims["sub"]),
                session_id=UUID(claims["sid"]),
                display_name=claims.get("name"),
            )
        except (jwt.PyJWTError, ValueError):
            return None
