"""Handler for :class:`ResolveVoicePreferences`."""

from __future__ import annotations

from mindos.modules.voice.application.config import VoiceDefaults
from mindos.modules.voice.application.features.resolve_voice_preferences.query import (
    ResolvedVoice,
    ResolveVoicePreferences,
)
from mindos.modules.voice.application.ports import VoicePreferencesRepository
from mindos.shared.application import Handler
from mindos.shared.domain import Result


class ResolveVoicePreferencesHandler(Handler[ResolveVoicePreferences, ResolvedVoice]):
    """Turns a user's preferences (or the defaults) into the conversation's voice settings.

    Never fails, so a conversation always starts. Guests get the defaults.
    """

    def __init__(self, preferences: VoicePreferencesRepository, defaults: VoiceDefaults) -> None:
        """Create the handler.

        Args:
            preferences: Preferences persistence.
            defaults: Defaults and the voice catalog.
        """
        self._preferences = preferences
        self._defaults = defaults

    async def handle(self, message: ResolveVoicePreferences) -> Result[ResolvedVoice]:
        """Return the voice settings for this conversation."""
        d = self._defaults
        saved = await self._preferences.find_by_user(message.user_id) if message.user_id else None
        if saved is None:
            return Result.ok(
                ResolvedVoice(voice=d.voice, speed=d.speed, thinking_sound=d.thinking_sound)
            )
        return Result.ok(
            ResolvedVoice(
                # A voice removed from the catalog since it was saved: speak with the default.
                voice=saved.voice if d.offers(saved.voice) else d.voice,
                speed=saved.speed,
                thinking_sound=saved.thinking_sound,
            )
        )
