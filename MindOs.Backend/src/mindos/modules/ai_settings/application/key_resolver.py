"""Decides which API key a use case should use. Shared by every AI settings slice."""

from __future__ import annotations

from mindos.modules.ai_settings.application.config import AiDefaults
from mindos.modules.ai_settings.domain import AiConfiguration, AiProvider
from mindos.shared.application import SealedSecret, SecretCipher


class KeyResolver:
    """Chooses a key in one fixed order, so listing, saving and conversations agree.

    Order: a key supplied in the request → the user's stored key for that provider → the
    service's default Gemini key (Gemini only). Anthropic has no service default: Claude
    always runs on the user's own key.
    """

    def __init__(self, cipher: SecretCipher, defaults: AiDefaults) -> None:
        """Create the resolver.

        Args:
            cipher: Decrypts stored keys.
            defaults: Holds the service's Gemini key.
        """
        self._cipher = cipher
        self._defaults = defaults

    def resolve(
        self,
        provider: AiProvider,
        configuration: AiConfiguration | None,
        supplied: str | None = None,
    ) -> str | None:
        """Return the key to use, or ``None`` if there isn't one.

        Args:
            provider: The provider being called.
            configuration: The user's configuration, if saved.
            supplied: A key typed into the request, not yet saved.

        Returns:
            The plaintext key, kept in memory only.
        """
        if supplied:
            return supplied
        stored = configuration.keys.get(provider) if configuration else None
        if stored is not None:
            return self._cipher.open(SealedSecret(stored.ciphertext, stored.key_id))
        if provider is AiProvider.GEMINI and self._defaults.gemini_api_key:
            return self._defaults.gemini_api_key
        return None
