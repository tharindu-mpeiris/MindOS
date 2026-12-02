"""Creates a session and its tokens: shared by every slice that signs a user in."""

from __future__ import annotations

from uuid import uuid4

from mindos.modules.identity.application.config import IdentityConfig
from mindos.modules.identity.application.dtos import AuthTokens, UserView
from mindos.modules.identity.application.ports import AccessTokenIssuer, UserSessionRepository
from mindos.modules.identity.application.secrets import RefreshToken
from mindos.modules.identity.domain import User, UserSession
from mindos.shared.domain import Clock


class SessionStarter:
    """Starts a :class:`UserSession` and returns the token pair for it.

    Used by the desktop code exchange today, and by any future sign-in method, so session
    creation and token issuing never diverge between them.
    """

    def __init__(
        self,
        sessions: UserSessionRepository,
        tokens: AccessTokenIssuer,
        clock: Clock,
        config: IdentityConfig,
    ) -> None:
        """Create the starter.

        Args:
            sessions: Where the session is stored.
            tokens: Signs the access token.
            clock: Current time.
            config: Session lifetime.
        """
        self._sessions = sessions
        self._tokens = tokens
        self._clock = clock
        self._config = config

    async def start(self, user: User) -> AuthTokens:
        """Sign ``user`` in on a new session.

        Args:
            user: The authenticated user.

        Returns:
            Fresh access and refresh tokens.
        """
        refresh = RefreshToken.new(uuid4())
        session = UserSession.start(
            session_id=refresh.session_id,
            user_id=user.id,
            token_hash=refresh.secret_hash,
            now=self._clock.now(),
            lifetime=self._config.session_lifetime,
        )
        await self._sessions.add(session)
        return self.tokens_for(user, session, refresh)

    def tokens_for(self, user: User, session: UserSession, refresh: RefreshToken) -> AuthTokens:
        """Build the token pair for an existing session.

        Args:
            user: The session's user.
            session: The session.
            refresh: The refresh token just issued for it.

        Returns:
            The token pair.
        """
        access = self._tokens.issue(
            user_id=user.id, session_id=session.id, display_name=user.display_name
        )
        return AuthTokens(
            access_token=access.token,
            refresh_token=str(refresh),
            expires_at=access.expires_at,
            user=UserView.model_validate(user),
        )
