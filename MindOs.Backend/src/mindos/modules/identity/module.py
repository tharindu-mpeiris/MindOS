"""Identity module composition: builds its adapters, registers its slices, returns its router."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta

from fastapi import APIRouter

from mindos.modules.identity.application.config import IdentityConfig
from mindos.modules.identity.application.features.complete_provider_callback import (
    handler as callback_handler,
)
from mindos.modules.identity.application.features.complete_provider_callback import (
    route as callback_route,
)
from mindos.modules.identity.application.features.complete_provider_callback.command import (
    CompleteProviderCallback,
)
from mindos.modules.identity.application.features.exchange_desktop_code import (
    route as exchange_route,
)
from mindos.modules.identity.application.features.exchange_desktop_code.command import (
    ExchangeDesktopCode,
)
from mindos.modules.identity.application.features.exchange_desktop_code.handler import (
    ExchangeDesktopCodeHandler,
)
from mindos.modules.identity.application.features.get_current_user import route as me_route
from mindos.modules.identity.application.features.get_current_user.handler import (
    GetCurrentUserHandler,
)
from mindos.modules.identity.application.features.get_current_user.query import GetCurrentUser
from mindos.modules.identity.application.features.list_providers import route as providers_route
from mindos.modules.identity.application.features.list_providers.handler import (
    ListProvidersHandler,
)
from mindos.modules.identity.application.features.list_providers.query import ListProviders
from mindos.modules.identity.application.features.refresh_session import route as refresh_route
from mindos.modules.identity.application.features.refresh_session.command import RefreshSession
from mindos.modules.identity.application.features.refresh_session.handler import (
    RefreshSessionHandler,
)
from mindos.modules.identity.application.features.sign_out import route as sign_out_route
from mindos.modules.identity.application.features.sign_out.command import SignOut
from mindos.modules.identity.application.features.sign_out.handler import SignOutHandler
from mindos.modules.identity.application.features.start_desktop_sign_in import (
    route as start_route,
)
from mindos.modules.identity.application.features.start_desktop_sign_in.command import (
    StartDesktopSignIn,
)
from mindos.modules.identity.application.features.start_desktop_sign_in.handler import (
    StartDesktopSignInHandler,
)
from mindos.modules.identity.application.session_starter import SessionStarter
from mindos.modules.identity.infrastructure.jwt_tokens import JwtAccessTokens
from mindos.modules.identity.infrastructure.oidc_gateway import (
    OidcGateway,
    OidcProvider,
    google_provider,
    microsoft_provider,
)
from mindos.modules.identity.infrastructure.repositories import (
    SqlUserRepository,
    SqlUserSessionRepository,
)
from mindos.shared.application import AccessTokenVerifier
from mindos.shared.infrastructure.database import SqlScope
from mindos.shared.infrastructure.module_context import ModuleContext


@dataclass(frozen=True, slots=True)
class IdentitySettings:
    """Everything the identity module needs from configuration.

    Attributes:
        signing_key: HMAC key for access tokens.
        public_base_url: The backend's public origin (callback URLs, token issuer).
        access_token_lifetime: Access token validity.
        google_client_id: Google OAuth client id ("" disables Google).
        google_client_secret: Google OAuth client secret.
        microsoft_client_id: Microsoft client id ("" disables Microsoft).
        microsoft_client_secret: Microsoft client secret.
        microsoft_tenant: Entra tenant, or ``common``.
        policy: Session and redirect policy.
    """

    signing_key: str
    public_base_url: str
    access_token_lifetime: timedelta = timedelta(minutes=15)
    google_client_id: str = ""
    google_client_secret: str = ""
    microsoft_client_id: str = ""
    microsoft_client_secret: str = ""
    microsoft_tenant: str = "common"
    policy: IdentityConfig = field(default_factory=IdentityConfig)

    def providers(self) -> list[OidcProvider]:
        """Providers that have credentials, in display order."""
        configured: list[OidcProvider] = []
        if self.google_client_id and self.google_client_secret:
            configured.append(google_provider(self.google_client_id, self.google_client_secret))
        if self.microsoft_client_id and self.microsoft_client_secret:
            configured.append(
                microsoft_provider(
                    self.microsoft_client_id, self.microsoft_client_secret, self.microsoft_tenant
                )
            )
        return configured


@dataclass(frozen=True, slots=True)
class IdentityModule:
    """What registering the module produces.

    Attributes:
        router: The module's HTTP routes, mounted at ``/api/auth``.
        token_verifier: Checks bearer tokens for every other module.
    """

    router: APIRouter
    token_verifier: AccessTokenVerifier


def register(context: ModuleContext, settings: IdentitySettings) -> IdentityModule:
    """Wire the identity module into the application.

    Args:
        context: Shared services.
        settings: Identity configuration.

    Returns:
        The module's router and token verifier.
    """
    clock, cache, policy = context.clock, context.cache, settings.policy
    gateway = OidcGateway(context.http, settings.providers(), settings.public_base_url)
    tokens = JwtAccessTokens(
        settings.signing_key, settings.public_base_url, settings.access_token_lifetime, clock
    )

    def starter(scope: SqlScope) -> SessionStarter:
        return SessionStarter(SqlUserSessionRepository(scope.session), tokens, clock, policy)

    m = context.mediator
    m.register(ListProviders, lambda s: ListProvidersHandler(gateway))
    m.register(StartDesktopSignIn, lambda s: StartDesktopSignInHandler(gateway, cache, policy))
    m.register(
        CompleteProviderCallback,
        lambda s: callback_handler.CompleteProviderCallbackHandler(
            gateway, SqlUserRepository(s.session), cache, clock, policy
        ),
    )
    m.register(
        ExchangeDesktopCode,
        lambda s: ExchangeDesktopCodeHandler(cache, SqlUserRepository(s.session), starter(s)),
    )
    m.register(
        RefreshSession,
        lambda s: RefreshSessionHandler(
            SqlUserSessionRepository(s.session),
            SqlUserRepository(s.session),
            starter(s),
            s.unit_of_work,
            clock,
            policy,
        ),
    )
    m.register(SignOut, lambda s: SignOutHandler(SqlUserSessionRepository(s.session), clock))
    m.register(GetCurrentUser, lambda s: GetCurrentUserHandler(SqlUserRepository(s.session)))

    router = APIRouter(prefix="/api/auth", tags=["Identity"])
    for slice_route in (
        providers_route,
        start_route,
        callback_route,
        exchange_route,
        refresh_route,
        sign_out_route,
        me_route,
    ):
        router.include_router(slice_route.router)
    return IdentityModule(router=router, token_verifier=tokens)
