"""One OpenID Connect adapter for every provider; providers differ only in configuration."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from mindos.modules.identity.application.ports import ExternalIdentity, ProviderInfo
from mindos.modules.identity.domain import AuthProvider, IdentityErrors
from mindos.shared.domain import Result

_log = logging.getLogger(__name__)
_JWKS_TTL_SECONDS = 3600


@dataclass(frozen=True, slots=True)
class OidcProvider:
    """Everything that differs between providers.

    Attributes:
        provider: Which provider.
        display_name: Login button label.
        client_id: OAuth client id; also the expected ID-token audience.
        client_secret: OAuth client secret.
        authorize_url: Authorization endpoint.
        token_url: Token endpoint.
        jwks_url: Signing keys for ID tokens.
        issuer_is_valid: Checks the ``iss`` claim (Microsoft's varies by tenant).
        email_is_verified: Reads whether the provider vouches for the email.
    """

    provider: AuthProvider
    display_name: str
    client_id: str
    client_secret: str
    authorize_url: str
    token_url: str
    jwks_url: str
    issuer_is_valid: Callable[[dict[str, Any]], bool]
    email_is_verified: Callable[[dict[str, Any]], bool]
    scopes: str = field(default="openid email profile")


def google_provider(client_id: str, client_secret: str) -> OidcProvider:
    """Configuration for Google sign-in."""
    issuers = {"https://accounts.google.com", "accounts.google.com"}
    return OidcProvider(
        provider=AuthProvider.GOOGLE,
        display_name="Google",
        client_id=client_id,
        client_secret=client_secret,
        authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        token_url="https://oauth2.googleapis.com/token",  # noqa: S106 - a URL, not a secret
        jwks_url="https://www.googleapis.com/oauth2/v3/certs",
        issuer_is_valid=lambda claims: claims.get("iss") in issuers,
        email_is_verified=lambda claims: claims.get("email_verified") is True,
    )


def microsoft_provider(client_id: str, client_secret: str, tenant: str) -> OidcProvider:
    """Configuration for Microsoft (Entra ID) sign-in.

    With the ``common`` or ``organizations`` tenant, the issuer names the user's own tenant,
    so it's checked against the ``tid`` claim rather than a fixed string. Microsoft doesn't
    assert email verification, so its emails never link to existing accounts.
    """
    base = f"https://login.microsoftonline.com/{tenant}"
    return OidcProvider(
        provider=AuthProvider.MICROSOFT,
        display_name="Microsoft",
        client_id=client_id,
        client_secret=client_secret,
        authorize_url=f"{base}/oauth2/v2.0/authorize",
        token_url=f"{base}/oauth2/v2.0/token",
        jwks_url=f"{base}/discovery/v2.0/keys",
        issuer_is_valid=lambda claims: (
            claims.get("iss") == f"https://login.microsoftonline.com/{claims.get('tid')}/v2.0"
        ),
        email_is_verified=lambda claims: False,
    )


class OidcGateway:
    """Implements :class:`~mindos.modules.identity.application.ports.IdentityProviderGateway`.

    Runs the authorization-code flow with PKCE against any configured provider and
    verifies ID tokens locally against the provider's JWKS (cached for an hour, refreshed
    early when an unknown key id appears, which is how providers roll keys).
    """

    def __init__(
        self, http: httpx.AsyncClient, providers: list[OidcProvider], public_base_url: str
    ) -> None:
        """Create the gateway.

        Args:
            http: Shared HTTP client.
            providers: Providers with credentials, in display order.
            public_base_url: The backend's public origin, used to build callback URLs.
        """
        self._http = http
        self._providers = {p.provider: p for p in providers}
        self._public_base_url = public_base_url.rstrip("/")
        self._jwks: dict[AuthProvider, tuple[float, dict[str, Any]]] = {}

    def configured_providers(self) -> list[ProviderInfo]:
        """List configured providers."""
        return [ProviderInfo(p.provider, p.display_name) for p in self._providers.values()]

    def authorization_url(
        self, provider: AuthProvider, *, state: str, nonce: str, code_challenge: str
    ) -> str:
        """Build the provider's authorize URL."""
        config = self._providers[provider]
        query = {
            "response_type": "code",
            "client_id": config.client_id,
            "redirect_uri": self._callback_url(provider),
            "scope": config.scopes,
            "state": state,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
        return f"{config.authorize_url}?{urlencode(query)}"

    async def exchange_code(
        self, provider: AuthProvider, *, code: str, code_verifier: str, nonce: str
    ) -> Result[ExternalIdentity]:
        """Exchange the code and verify the ID token."""
        config = self._providers.get(provider)
        if config is None:
            return Result.fail(IdentityErrors.PROVIDER_NOT_CONFIGURED)
        try:
            response = await self._http.post(
                config.token_url,
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": self._callback_url(provider),
                    "client_id": config.client_id,
                    "client_secret": config.client_secret,
                    "code_verifier": code_verifier,
                },
            )
            response.raise_for_status()
            claims = await self._verify(config, str(response.json()["id_token"]))
        except (httpx.HTTPError, KeyError, jwt.PyJWTError) as exc:
            _log.warning(
                "provider sign-in failed", extra={"provider": provider, "error": type(exc).__name__}
            )
            return Result.fail(IdentityErrors.PROVIDER_REJECTED)

        if claims.get("nonce") != nonce or not config.issuer_is_valid(claims):
            return Result.fail(IdentityErrors.PROVIDER_REJECTED)
        email = claims.get("email") or claims.get("preferred_username")
        if not email:
            return Result.fail(IdentityErrors.PROVIDER_REJECTED)
        return Result.ok(
            ExternalIdentity(
                provider=provider,
                subject=str(claims["sub"]),
                email=str(email),
                email_verified=config.email_is_verified(claims),
                display_name=claims.get("name"),
            )
        )

    async def _verify(self, config: OidcProvider, id_token: str) -> dict[str, Any]:
        key_id = jwt.get_unverified_header(id_token).get("kid")
        if not isinstance(key_id, str):
            raise jwt.InvalidTokenError("ID token has no key id.")
        jwks = await self._keys(config, force=False)
        if key_id not in jwks:
            jwks = await self._keys(config, force=True)
        claims: dict[str, Any] = jwt.decode(
            id_token,
            key=jwt.PyJWK(jwks[key_id]).key,
            algorithms=["RS256"],
            audience=config.client_id,
            options={"require": ["exp", "iat", "sub", "iss", "aud"]},
            leeway=60,
        )
        return claims

    async def _keys(self, config: OidcProvider, *, force: bool) -> dict[str, Any]:
        cached = self._jwks.get(config.provider)
        if cached and not force and time.monotonic() - cached[0] < _JWKS_TTL_SECONDS:
            return cached[1]
        response = await self._http.get(config.jwks_url)
        response.raise_for_status()
        keys = {key["kid"]: key for key in response.json()["keys"]}
        self._jwks[config.provider] = (time.monotonic(), keys)
        return keys

    def _callback_url(self, provider: AuthProvider) -> str:
        return f"{self._public_base_url}/api/auth/callback/{provider.value}"
