"""Voice preferences: catalog rules, defaults, and what the worker resolves."""

from __future__ import annotations

from uuid import uuid4

from mindos.modules.voice.application.config import VoiceDefaults, VoiceOption
from mindos.modules.voice.application.features.get_voice_preferences.handler import (
    GetVoicePreferencesHandler,
)
from mindos.modules.voice.application.features.get_voice_preferences.query import (
    GetVoicePreferences,
)
from mindos.modules.voice.application.features.resolve_voice_preferences.handler import (
    ResolveVoicePreferencesHandler,
)
from mindos.modules.voice.application.features.resolve_voice_preferences.query import (
    ResolveVoicePreferences,
)
from mindos.modules.voice.application.features.save_voice_preferences.command import (
    SaveVoicePreferences,
)
from mindos.modules.voice.application.features.save_voice_preferences.handler import (
    SaveVoicePreferencesHandler,
)
from mindos.modules.voice.domain import SpeechSpeed, VoiceErrors
from tests.fakes import FakeClock, VoicePreferencesRepo

DEFAULTS = VoiceDefaults(
    voice="default-voice",
    suggested=(VoiceOption("calm", "Calm", "Calm"), VoiceOption("default-voice", "Dup", "Dup")),
)


def save(user_id: object, voice: str, speed: SpeechSpeed, thinking: bool) -> SaveVoicePreferences:
    return SaveVoicePreferences.model_validate(
        {"user_id": user_id, "voice": voice, "speed": speed, "thinking_sound": thinking}
    )


def test_catalog_puts_the_default_first_without_repeats() -> None:
    assert [v.id for v in DEFAULTS.catalog] == ["default-voice", "calm"]
    assert DEFAULTS.offers("calm") and not DEFAULTS.offers("nope")


async def test_defaults_apply_until_the_first_save_then_the_save_does() -> None:
    repo, user = VoicePreferencesRepo(), uuid4()
    get = GetVoicePreferencesHandler(repo, DEFAULTS)
    before = (await get.handle(GetVoicePreferences(user_id=user))).value
    assert (before.voice, before.speed, before.uses_default) == (
        "default-voice",
        SpeechSpeed.NORMAL,
        True,
    )

    saver = SaveVoicePreferencesHandler(repo, DEFAULTS, FakeClock())
    assert (await saver.handle(save(user, "calm", SpeechSpeed.SLOW, False))).is_ok
    assert (await saver.handle(save(user, "calm", SpeechSpeed.FAST, False))).is_ok
    assert len(repo.items) == 1

    after = (await get.handle(GetVoicePreferences(user_id=user))).value
    assert (after.voice, after.speed, after.thinking_sound, after.uses_default) == (
        "calm",
        SpeechSpeed.FAST,
        False,
        False,
    )


async def test_a_voice_outside_the_catalog_is_rejected() -> None:
    repo = VoicePreferencesRepo()
    saver = SaveVoicePreferencesHandler(repo, DEFAULTS, FakeClock())
    result = await saver.handle(save(uuid4(), "nope", SpeechSpeed.NORMAL, True))
    assert result.error == VoiceErrors.VOICE_NOT_OFFERED
    assert not repo.items


async def test_worker_resolves_guest_defaults_and_drops_a_retired_voice() -> None:
    repo, user = VoicePreferencesRepo(), uuid4()
    await SaveVoicePreferencesHandler(repo, DEFAULTS, FakeClock()).handle(
        save(user, "calm", SpeechSpeed.SLOW, False)
    )

    guest = await ResolveVoicePreferencesHandler(repo, DEFAULTS).handle(ResolveVoicePreferences())
    assert guest.value.voice == "default-voice" and guest.value.thinking_sound

    # The catalog no longer offers "calm": the user keeps their speed, with the default voice.
    trimmed = VoiceDefaults(voice="default-voice", suggested=())
    mine = await ResolveVoicePreferencesHandler(repo, trimmed).handle(
        ResolveVoicePreferences(user_id=user)
    )
    assert (mine.value.voice, mine.value.speed, mine.value.thinking_sound) == (
        "default-voice",
        SpeechSpeed.SLOW,
        False,
    )
