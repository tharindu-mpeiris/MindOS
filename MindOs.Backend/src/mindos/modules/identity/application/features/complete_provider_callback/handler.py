"""Handler for :class:`CompleteProviderCallback`."""

from __future__ import annotations

from urllib.parse import urlencode

from mindos.modules.identity.application.config import IdentityConfig
from mindos.modules.identity.application.features.complete_provider_callback.command import (
    CompleteProviderCallback,
)
from mindos.modules.identity.application.pending import DesktopCode, PendingSignIn
from mindos.modules.identity.application.ports import (
    ExternalIdentity,
    IdentityProviderGateway,
    UserRepository,
)
from mindos.modules.identity.application.secrets import random_token
from mindos.modules.identity.domain import IdentityErrors, User
from mindos.shared.application import Cache, Handler
from mindos.shared.domain import Clock, Result


class CompleteProviderCallbackHandler(Handler[CompleteProviderCallback, str]):
    """Verifies the provider's answer, signs the user up or in, and issues a one-time code.

    Account linking: a returning provider identity maps to its user. A new identity whose
    email the provider has *verified* links to an existing user with that email. Anything
    else creates a new user. Unverified emails never link, which stops one provider from
    being used to take over an account created with another.
    """

    def __init__(
        self,
        gateway: IdentityProviderGateway,
        users: UserRepository,
        cache: Cache,
        clock: Clock,
        config: IdentityConfig,
    ) -> None:
        """Create the handler.

        Args:
            gateway: Exchanges the provider code and verifies the ID token.
            users: User persistence.
            cache: Holds pending sign-ins and one-time codes.
            clock: Current time.
            config: Redirect URI and code lifetime.
        """
        self._gateway = gateway
        self._users = users
        self._cache = cache
        self._clock = clock
        self._config = config

    async def handle(self, message: CompleteProviderCallback) -> Result[str]:
        """Return the deep link for the desktop, or fail if the ``state`` is unknown.

        An unknown ``state`` is the only failure: without it there's no desktop ``state``
        to put in a deep link, so the browser shows an error page instead.
        """
        pending = await self._cache.take(PendingSignIn.cache_key(message.state), PendingSignIn)
        if pending is None or pending.provider != message.provider:
            return Result.fail(IdentityErrors.INVALID_STATE)
        if message.error or not message.code:
            return Result.ok(self._deep_link(state=pending.desktop_state, error="cancelled"))

        identity = await self._gateway.exchange_code(
            message.provider, code=message.code, code_verifier=pending.verifier, nonce=pending.nonce
        )
        if not identity.is_ok:
            return Result.ok(
                self._deep_link(state=pending.desktop_state, error="provider_rejected")
            )

        user = await self._sign_up_or_in(identity.value)
        code = random_token()
        await self._cache.set(
            DesktopCode.cache_key(code),
            DesktopCode(user_id=user.id, code_challenge=pending.code_challenge),
            self._config.exchange_code_ttl,
        )
        return Result.ok(self._deep_link(state=pending.desktop_state, code=code))

    async def _sign_up_or_in(self, identity: ExternalIdentity) -> User:
        now = self._clock.now()
        user = await self._users.find_by_external(identity.provider, identity.subject)
        if user is None and identity.email_verified:
            user = await self._users.find_by_email(identity.email.lower())
        if user is None:
            user = User.register(
                email=identity.email,
                display_name=identity.display_name,
                provider=identity.provider,
                subject=identity.subject,
                now=now,
            )
            await self._users.add(user)
            return user
        user.link(identity.provider, identity.subject, now)
        user.refresh_profile(identity.display_name, now)
        return user

    def _deep_link(self, *, state: str, code: str | None = None, error: str | None = None) -> str:
        params = (
            {"state": state}
            | ({"code": code} if code else {})
            | ({"error": error} if error else {})
        )
        return f"{self._config.desktop_redirect_uri}?{urlencode(params)}"
