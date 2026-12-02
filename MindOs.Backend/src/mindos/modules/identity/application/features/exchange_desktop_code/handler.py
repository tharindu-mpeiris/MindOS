"""Handler for :class:`ExchangeDesktopCode`."""

from __future__ import annotations

from mindos.modules.identity.application.dtos import AuthTokens
from mindos.modules.identity.application.features.exchange_desktop_code.command import (
    ExchangeDesktopCode,
)
from mindos.modules.identity.application.pending import DesktopCode
from mindos.modules.identity.application.ports import UserRepository
from mindos.modules.identity.application.secrets import pkce_matches
from mindos.modules.identity.application.session_starter import SessionStarter
from mindos.modules.identity.domain import IdentityErrors
from mindos.shared.application import Cache, Handler
from mindos.shared.domain import Result


class ExchangeDesktopCodeHandler(Handler[ExchangeDesktopCode, AuthTokens]):
    """Burns the code, proves the caller started this sign-in, then opens a session.

    The code is deleted on first use whatever happens next, so a leaked deep link can't be
    replayed, and a wrong verifier can't be retried against the same code.
    """

    def __init__(self, cache: Cache, users: UserRepository, starter: SessionStarter) -> None:
        """Create the handler.

        Args:
            cache: Holds the one-time codes.
            users: Loads the signed-in user.
            starter: Opens the session and issues tokens.
        """
        self._cache = cache
        self._users = users
        self._starter = starter

    async def handle(self, message: ExchangeDesktopCode) -> Result[AuthTokens]:
        """Return tokens, or fail on an unknown code or a verifier mismatch."""
        stored = await self._cache.take(DesktopCode.cache_key(message.code), DesktopCode)
        if stored is None:
            return Result.fail(IdentityErrors.INVALID_CODE)
        if not pkce_matches(message.code_verifier, stored.code_challenge):
            return Result.fail(IdentityErrors.PKCE_MISMATCH)

        user = await self._users.get(stored.user_id)
        if user is None:
            return Result.fail(IdentityErrors.USER_NOT_FOUND)
        return Result.ok(await self._starter.start(user))
