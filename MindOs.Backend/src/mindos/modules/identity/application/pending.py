"""Short-lived sign-in state kept in the cache between browser redirects."""

from __future__ import annotations

from uuid import UUID

from mindos.modules.identity.domain import AuthProvider
from mindos.shared.application import Dto


class PendingSignIn(Dto):
    """A sign-in started from the desktop and waiting for the provider's callback.

    Attributes:
        provider: The provider the user chose.
        desktop_state: The desktop's ``state``, echoed back in the deep link.
        code_challenge: The desktop's PKCE challenge, bound to the exchange code later.
        nonce: The backend's nonce, checked against the provider's ID token.
        verifier: The backend's own PKCE verifier for the provider exchange.
    """

    provider: AuthProvider
    desktop_state: str
    code_challenge: str
    nonce: str
    verifier: str

    @staticmethod
    def cache_key(state: str) -> str:
        """Cache key for the backend ``state`` sent to the provider."""
        return f"identity:pending:{state}"


class DesktopCode(Dto):
    """A single-use code the desktop swaps for tokens.

    Attributes:
        user_id: Who signed in.
        code_challenge: Only the holder of the matching verifier may redeem it.
    """

    user_id: UUID
    code_challenge: str

    @staticmethod
    def cache_key(code: str) -> str:
        """Cache key for a code."""
        return f"identity:code:{code}"
