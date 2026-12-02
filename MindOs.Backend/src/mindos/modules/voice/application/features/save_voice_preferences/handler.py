"""Handler for :class:`SaveVoicePreferences`."""

from __future__ import annotations

from mindos.modules.voice.application.config import VoiceDefaults
from mindos.modules.voice.application.features.save_voice_preferences.command import (
    SaveVoicePreferences,
)
from mindos.modules.voice.application.ports import VoicePreferencesRepository
from mindos.modules.voice.domain import VoiceErrors, VoicePreferences
from mindos.shared.application import Handler
from mindos.shared.domain import Clock, Result


class SaveVoicePreferencesHandler(Handler[SaveVoicePreferences, None]):
    """Saves the choice, accepting only voices the server offers.

    Restricting voices to the catalog means a saved preference is always one the agent can
    speak with. Idempotent: saving the same values twice leaves the same state.
    """

    def __init__(
        self, preferences: VoicePreferencesRepository, defaults: VoiceDefaults, clock: Clock
    ) -> None:
        """Create the handler.

        Args:
            preferences: Preferences persistence.
            defaults: The voice catalog.
            clock: Current time.
        """
        self._preferences = preferences
        self._defaults = defaults
        self._clock = clock

    async def handle(self, message: SaveVoicePreferences) -> Result[None]:
        """Save, or ``voice.voice_not_offered``."""
        if not self._defaults.offers(message.voice):
            return Result.fail(VoiceErrors.VOICE_NOT_OFFERED)
        now = self._clock.now()
        saved = await self._preferences.find_by_user(message.user_id)
        if saved is None:
            await self._preferences.add(
                VoicePreferences.create(
                    user_id=message.user_id,
                    voice=message.voice,
                    speed=message.speed,
                    thinking_sound=message.thinking_sound,
                    now=now,
                )
            )
        else:
            saved.change(
                voice=message.voice,
                speed=message.speed,
                thinking_sound=message.thinking_sound,
                now=now,
            )
        return Result.ok(None)
