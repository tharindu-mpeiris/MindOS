"""Handler for :class:`ResolveModelBinding`."""

from __future__ import annotations

from typing import assert_never

from mindos.modules.ai_settings.application.config import AiDefaults
from mindos.modules.ai_settings.application.features.resolve_model_binding.query import (
    ResolveModelBinding,
)
from mindos.modules.ai_settings.application.key_resolver import KeyResolver
from mindos.modules.ai_settings.application.ports import AiConfigurationRepository
from mindos.modules.ai_settings.domain import (
    AiProvider,
    AnthropicBinding,
    GeminiBinding,
    InferenceFallback,
    ModelBinding,
)
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class ResolveModelBindingHandler(Handler[ResolveModelBinding, ModelBinding]):
    """Turns a user's configuration (or the defaults) into a concrete binding.

    Never fails: when no key is usable it falls back to LiveKit Inference, so a conversation
    always starts. Guests always get the defaults; their conversations never touch a user key.
    """

    def __init__(
        self, configurations: AiConfigurationRepository, keys: KeyResolver, defaults: AiDefaults
    ) -> None:
        """Create the handler.

        Args:
            configurations: Loads the user's configuration.
            keys: Picks and decrypts the key.
            defaults: Default provider, model and fallback.
        """
        self._configurations = configurations
        self._keys = keys
        self._defaults = defaults

    async def handle(self, message: ResolveModelBinding) -> Result[ModelBinding]:
        """Return the binding for this conversation."""
        config = (
            await self._configurations.find_by_user(message.user_id) if message.user_id else None
        )
        if config is None and self._defaults.on_inference:
            return Result.ok(InferenceFallback(self._defaults.model, reason="default"))
        provider = config.provider if config else self._defaults.provider
        model = config.model if config else self._defaults.model
        key = self._keys.resolve(provider, config)
        if key is None:
            return Result.ok(InferenceFallback(self._defaults.inference_model, reason="no_key"))

        binding: ModelBinding
        match provider:
            case AiProvider.GEMINI:
                binding = GeminiBinding(model, key)
            case AiProvider.ANTHROPIC:
                binding = AnthropicBinding(model, key)
            case _:
                assert_never(provider)
        return Result.ok(binding)
