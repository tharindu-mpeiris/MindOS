"""Handler for :class:`RefreshSession`."""

from __future__ import annotations

from mindos.modules.identity.application.config import IdentityConfig
from mindos.modules.identity.application.dtos import AuthTokens
from mindos.modules.identity.application.features.refresh_session.command import RefreshSession
from mindos.modules.identity.application.ports import UserRepository, UserSessionRepository
from mindos.modules.identity.application.secrets import RefreshToken
from mindos.modules.identity.application.session_starter import SessionStarter
from mindos.modules.identity.domain import IdentityErrors
from mindos.shared.application import Handler, UnitOfWork
from mindos.shared.domain import Clock, Result


class RefreshSessionHandler(Handler[RefreshSession, AuthTokens]):
    """Rotates the refresh token; revokes the session if an old token is replayed.

    Revocation is checked here and only here, so a revoked session's access token stays
    valid until it expires (at most 15 minutes). That trade-off keeps every authenticated
    request free of a database lookup.
    """

    def __init__(
        self,
        sessions: UserSessionRepository,
        users: UserRepository,
        starter: SessionStarter,
        unit_of_work: UnitOfWork,
        clock: Clock,
        config: IdentityConfig,
    ) -> None:
        """Create the handler.

        Args:
            sessions: Session persistence.
            users: Loads the session's user.
            starter: Builds the token pair.
            unit_of_work: Used to persist a reuse revocation even though the call fails.
            clock: Current time.
            config: Session lifetime.
        """
        self._sessions = sessions
        self._users = users
        self._starter = starter
        self._unit_of_work = unit_of_work
        self._clock = clock
        self._config = config

    async def handle(self, message: RefreshSession) -> Result[AuthTokens]:
        """Return a new token pair, or fail when the token is unknown, expired or replayed."""
        presented = RefreshToken.parse(message.refresh_token)
        session = await self._sessions.get(presented.session_id) if presented else None
        if presented is None or session is None:
            return Result.fail(IdentityErrors.SESSION_INVALID)

        replacement = RefreshToken.new(session.id)
        rotated = session.rotate(
            presented_hash=presented.secret_hash,
            new_hash=replacement.secret_hash,
            now=self._clock.now(),
            lifetime=self._config.session_lifetime,
        )
        if not rotated.is_ok:
            if rotated.error == IdentityErrors.SESSION_REVOKED:
                # The pipeline rolls back failed commands, but a reuse revocation must stick:
                # it's the whole point of detecting reuse.
                await self._unit_of_work.commit()
            return Result.fail(rotated.error)

        user = await self._users.get(session.user_id)
        if user is None:
            return Result.fail(IdentityErrors.USER_NOT_FOUND)
        return Result.ok(self._starter.tokens_for(user, session, replacement))
