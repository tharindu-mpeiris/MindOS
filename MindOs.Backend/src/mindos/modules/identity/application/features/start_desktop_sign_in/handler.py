"""Handler for :class:`StartDesktopSignIn`."""

from __future__ import annotations

from mindos.modules.identity.application.config import IdentityConfig
from mindos.modules.identity.application.features.start_desktop_sign_in.command import (
    StartDesktopSignIn,
)
from mindos.modules.identity.application.pending import PendingSignIn
from mindos.modules.identity.application.ports import IdentityProviderGateway
from mindos.modules.identity.application.secrets import pkce_challenge, random_token
from mindos.modules.identity.domain import IdentityErrors
from mindos.shared.application import Cache, Handler
from mindos.shared.domain import Result


class StartDesktopSignInHandler(Handler[StartDesktopSignIn, str]):
    """Stores the pending sign-in and builds the provider's authorize URL.

    The backend runs its *own* PKCE flow with the provider and keeps the desktop's
    challenge aside. The desktop's challenge is bound to the one-time code later, so only
    the app that started the sign-in can finish it.
    """

    def __init__(
        self, gateway: IdentityProviderGateway, cache: Cache, config: IdentityConfig
    ) -> None:
        """Create the handler.

        Args:
            gateway: Builds provider URLs.
            cache: Holds the pending sign-in until the callback.
            config: How long a pending sign-in may take.
        """
        self._gateway = gateway
        self._cache = cache
        self._config = config

    async def handle(self, message: StartDesktopSignIn) -> Result[str]:
        """Return the provider URL, or fail if the provider isn't configured."""
        configured = {info.provider for info in self._gateway.configured_providers()}
        if message.provider not in configured:
            return Result.fail(IdentityErrors.PROVIDER_NOT_CONFIGURED)

        state, nonce, verifier = random_token(), random_token(), random_token(48)
        pending = PendingSignIn(
            provider=message.provider,
            desktop_state=message.desktop_state,
            code_challenge=message.code_challenge,
            nonce=nonce,
            verifier=verifier,
        )
        await self._cache.set(
            PendingSignIn.cache_key(state), pending, self._config.pending_sign_in_ttl
        )
        return Result.ok(
            self._gateway.authorization_url(
                message.provider,
                state=state,
                nonce=nonce,
                code_challenge=pkce_challenge(verifier),
            )
        )
