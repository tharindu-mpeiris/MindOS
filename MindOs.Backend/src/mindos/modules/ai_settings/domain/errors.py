"""Every error the AI settings module can return, defined once."""

from __future__ import annotations

from typing import Final

from mindos.shared.domain import Error


class AiSettingsErrors:
    """Named errors shared by handlers, catalogs and tests."""

    KEY_MISSING: Final = Error.validation(
        "ai.key_missing", "Add an API key for this provider to load its models."
    )
    KEY_INVALID: Final = Error.validation(
        "ai.key_invalid", "The provider rejected this API key. Check it and try again."
    )
    KEY_FORMAT: Final = Error.validation(
        "ai.key_format", "That doesn't look like an API key for this provider."
    )
    MODEL_UNAVAILABLE: Final = Error.validation(
        "ai.model_unavailable", "That model isn't available with this key. Pick another."
    )
    PROVIDER_UNAVAILABLE: Final = Error.unavailable(
        "ai.provider_unavailable", "The provider isn't responding. Try again in a moment."
    )
