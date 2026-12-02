"""Handler for :class:`GetVoicePreferences`."""

from __future__ import annotations

from mindos.modules.voice.application.config import VoiceDefaults
from mindos.modules.voice.application.dtos import VoiceOptionView, VoicePreferencesView
from mindos.modules.voice.application.features.get_voice_preferences.query import (
    GetVoicePreferences,
)
from mindos.modules.voice.application.ports import VoicePreferencesRepository
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class GetVoicePreferencesHandler(Handler[GetVoicePreferences, VoicePreferencesView]):
    """Returns the saved preferences, or the defaults when nothing is saved yet."""

    def __init__(self, preferences: VoicePreferencesRepository, defaults: VoiceDefaults) -> None:
        """Create the handler.

        Args:
            preferences: Preferences persistence.
            defaults: What applies before the first save, and the voice catalog.
        """
        self._preferences = preferences
        self._defaults = defaults

    async def handle(self, message: GetVoicePreferences) -> Result[VoicePreferencesView]:
        """Return the view."""
        saved = await self._preferences.find_by_user(message.user_id)
        defaults = self._defaults
        voices = [VoiceOptionView.model_validate(option) for option in defaults.catalog]
        # A voice later dropped from the catalog falls back to the default, so the window
        # never shows a selection its list can't display.
        voice = saved.voice if saved and defaults.offers(saved.voice) else defaults.voice
        return Result.ok(
            VoicePreferencesView(
                voice=voice,
                speed=saved.speed if saved else defaults.speed,
                thinking_sound=saved.thinking_sound if saved else defaults.thinking_sound,
                voices=voices,
                uses_default=saved is None,
            )
        )
