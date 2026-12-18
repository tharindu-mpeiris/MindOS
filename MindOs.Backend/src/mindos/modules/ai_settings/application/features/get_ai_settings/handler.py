"""Handler for :class:`GetAiSettings`."""

from __future__ import annotations

from mindos.modules.ai_settings.application.config import AiDefaults
from mindos.modules.ai_settings.application.dtos import AiSettingsView, KeyStatus
from mindos.modules.ai_settings.application.features.get_ai_settings.query import GetAiSettings
from mindos.modules.ai_settings.application.ports import AiConfigurationRepository
from mindos.modules.ai_settings.domain import AiProvider
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class GetAiSettingsHandler(Handler[GetAiSettings, AiSettingsView]):
    """Returns the saved configuration, or the defaults when nothing is saved yet."""

    def __init__(self, configurations: AiConfigurationRepository, defaults: AiDefaults) -> None:
        """Create the handler.

        Args:
            configurations: Configuration persistence.
            defaults: What applies before the first save.
        """
        self._configurations = configurations
        self._defaults = defaults

    async def handle(self, message: GetAiSettings) -> Result[AiSettingsView]:
        """Return the view. Never includes key material."""
        config = await self._configurations.find_by_user(message.user_id)
        if config is None:
            return Result.ok(
                AiSettingsView(
                    provider=self._defaults.provider,
                    # An Inference model isn't one the provider's key can be saved with, so the
                    # user is offered the choice rather than shown an id that wouldn't work.
                    model="" if self._defaults.on_inference else self._defaults.model,
                    has_key=KeyStatus(gemini=False, anthropic=False),
                    uses_default=True,
                )
            )
        return Result.ok(
            AiSettingsView(
                provider=config.provider,
                model=config.model,
                has_key=KeyStatus(
                    gemini=config.has_key(AiProvider.GEMINI),
                    anthropic=config.has_key(AiProvider.ANTHROPIC),
                ),
                uses_default=False,
            )
        )
