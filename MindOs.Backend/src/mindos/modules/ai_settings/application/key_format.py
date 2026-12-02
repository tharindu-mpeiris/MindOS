"""One validator for every request that carries a provider key."""

from __future__ import annotations

from typing import Final, Protocol

from mindos.modules.ai_settings.domain import AiProvider, AiSettingsErrors
from mindos.shared.application import Validator
from mindos.shared.domain import Error

#: Published key prefixes. A wrong prefix is almost always a key pasted into the wrong
#: provider, which is worth catching before a network round trip.
_PREFIXES: Final = {AiProvider.GEMINI: "AIza", AiProvider.ANTHROPIC: "sk-ant-"}


class CarriesProviderKey(Protocol):
    """Any request with a provider and an optional key."""

    @property
    def provider(self) -> AiProvider:
        """The provider the key is for."""
        ...

    @property
    def api_key(self) -> str | None:
        """The key, if one was supplied."""
        ...


class ProviderKeyFormatValidator(Validator[CarriesProviderKey]):
    """Rejects a supplied key that can't belong to the chosen provider.

    Registered for both ``ListAvailableModels`` and ``SaveAiSettings``.
    """

    def validate(self, message: CarriesProviderKey) -> list[Error]:
        """Return a format error for a mismatched key; no error when no key is supplied."""
        if message.api_key and not message.api_key.startswith(_PREFIXES[message.provider]):
            return [AiSettingsErrors.KEY_FORMAT]
        return []
