"""Begin a desktop sign-in: remember the desktop's PKCE challenge, then go to the provider."""

from __future__ import annotations

from pydantic import Field

from mindos.modules.identity.domain import AuthProvider
from mindos.shared.application import Command, Dto

#: RFC 7636 S256 challenges are always 43 base64url characters.
_CHALLENGE_PATTERN = r"^[A-Za-z0-9_-]{43}$"


class StartDesktopSignIn(Dto, Command[str]):
    """Start signing in through the system browser.

    Returns the provider authorize URL to redirect the browser to.

    Attributes:
        provider: The provider the user picked.
        desktop_state: The desktop's anti-forgery value, echoed back in the deep link.
        code_challenge: S256 challenge of a verifier only the desktop holds.
    """

    provider: AuthProvider
    desktop_state: str = Field(min_length=16, max_length=256, pattern=r"^[A-Za-z0-9_-]+$")
    code_challenge: str = Field(pattern=_CHALLENGE_PATTERN)
