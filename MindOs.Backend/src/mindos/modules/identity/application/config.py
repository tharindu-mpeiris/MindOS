"""Settings the identity use cases need, built by the composition root."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta


@dataclass(frozen=True, slots=True)
class IdentityConfig:
    """Identity policy values.

    Attributes:
        desktop_redirect_uri: Where the browser hands control back to the desktop app,
            normally ``mindos://auth/callback``.
        session_lifetime: How long a session lives between refreshes.
        pending_sign_in_ttl: How long a started sign-in may take in the browser.
        exchange_code_ttl: How long the desktop has to redeem its one-time code.
    """

    desktop_redirect_uri: str = "mindos://auth/callback"
    session_lifetime: timedelta = timedelta(days=30)
    pending_sign_in_ttl: timedelta = timedelta(minutes=10)
    exchange_code_ttl: timedelta = timedelta(seconds=60)
