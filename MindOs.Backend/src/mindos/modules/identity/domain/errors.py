"""Every error the identity module can return, defined once."""

from __future__ import annotations

from typing import Final

from mindos.shared.domain import Error


class IdentityErrors:
    """Named errors, so handlers and tests refer to the same instances and codes."""

    PROVIDER_NOT_CONFIGURED: Final = Error.not_found(
        "identity.provider_not_configured", "That sign-in option isn't available."
    )
    INVALID_STATE: Final = Error.validation(
        "identity.invalid_state", "This sign-in link has expired. Start again from the app."
    )
    INVALID_CODE: Final = Error.unauthorized(
        "identity.invalid_code", "This sign-in has expired. Start again from the app."
    )
    PKCE_MISMATCH: Final = Error.unauthorized(
        "identity.pkce_mismatch", "This sign-in didn't come from this app. Start again."
    )
    SESSION_INVALID: Final = Error.unauthorized(
        "identity.session_invalid", "Your session has ended. Sign in again."
    )
    SESSION_REVOKED: Final = Error.unauthorized(
        "identity.session_revoked", "Your session was signed out. Sign in again."
    )
    USER_NOT_FOUND: Final = Error.not_found(
        "identity.user_not_found", "That account no longer exists."
    )
    PROVIDER_REJECTED: Final = Error.unauthorized(
        "identity.provider_rejected", "The sign-in provider didn't confirm who you are."
    )
