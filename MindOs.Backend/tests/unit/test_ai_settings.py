"""AI settings: saving, key handling and model binding resolution."""

from __future__ import annotations

import base64
import os
from uuid import uuid4

from mindos.modules.ai_settings.application.config import AiDefaults
from mindos.modules.ai_settings.application.features.get_ai_settings.handler import (
    GetAiSettingsHandler,
)
from mindos.modules.ai_settings.application.features.get_ai_settings.query import GetAiSettings
from mindos.modules.ai_settings.application.features.resolve_model_binding.handler import (
    ResolveModelBindingHandler,
)
from mindos.modules.ai_settings.application.features.resolve_model_binding.query import (
    ResolveModelBinding,
)
from mindos.modules.ai_settings.application.features.save_ai_settings.command import SaveAiSettings
from mindos.modules.ai_settings.application.features.save_ai_settings.handler import (
    SaveAiSettingsHandler,
)
from mindos.modules.ai_settings.application.key_format import ProviderKeyFormatValidator
from mindos.modules.ai_settings.application.key_resolver import KeyResolver
from mindos.modules.ai_settings.domain import (
    AiProvider,
    AiSettingsErrors,
    AnthropicBinding,
    GeminiBinding,
    InferenceFallback,
)
from mindos.shared.infrastructure.envelope_cipher import EnvelopeCipher
from tests.fakes import AiConfigRepo, FakeCatalog, FakeClock

CLAUDE_KEY = "sk-ant-" + "a" * 40
GEMINI_DEFAULT = "AIza" + "d" * 35


class World:
    """Everything a handler needs, wired with fakes."""

    def __init__(self, default_gemini_key: str = GEMINI_DEFAULT) -> None:
        self.clock = FakeClock()
        self.repo = AiConfigRepo()
        self.cipher = EnvelopeCipher(base64.b64encode(os.urandom(32)).decode(), "k1")
        self.defaults = AiDefaults(gemini_api_key=default_gemini_key)
        self.keys = KeyResolver(self.cipher, self.defaults)
        self.catalogs = {
            AiProvider.GEMINI: FakeCatalog(
                GEMINI_DEFAULT, ["gemini-3.1-flash-lite", "gemini-3.5-flash"]
            ),
            AiProvider.ANTHROPIC: FakeCatalog(
                CLAUDE_KEY, ["claude-sonnet-5-5", "claude-haiku-5-5"]
            ),
        }

    def save(self) -> SaveAiSettingsHandler:
        return SaveAiSettingsHandler(self.repo, self.catalogs, self.keys, self.cipher, self.clock)  # type: ignore[arg-type]

    def resolve(self) -> ResolveModelBindingHandler:
        return ResolveModelBindingHandler(self.repo, self.keys, self.defaults)  # type: ignore[arg-type]


async def test_save_claude_encrypts_key_and_switches_model() -> None:
    world, user = World(), uuid4()
    result = await world.save().handle(
        SaveAiSettings(
            user_id=user,
            provider=AiProvider.ANTHROPIC,
            model="claude-sonnet-5-5",
            api_key=CLAUDE_KEY,
        )
    )
    assert result.is_ok
    config = await world.repo.find_by_user(user)
    assert (config.provider, config.model) == (AiProvider.ANTHROPIC, "claude-sonnet-5-5")
    stored = config.keys[AiProvider.ANTHROPIC]
    assert CLAUDE_KEY.encode() not in stored.ciphertext
    assert "ciphertext" not in repr(stored)
    assert [e.name for e in config.pull_events()] == ["AiSettingsChanged"]

    view = await GetAiSettingsHandler(world.repo, world.defaults).handle(
        GetAiSettings(user_id=user)
    )  # type: ignore[arg-type]
    assert view.value.has_key.anthropic and not view.value.has_key.gemini
    assert not view.value.uses_default


async def test_save_rejects_model_the_key_cannot_use() -> None:
    world = World()
    result = await world.save().handle(
        SaveAiSettings(
            user_id=uuid4(),
            provider=AiProvider.ANTHROPIC,
            model="claude-imaginary",
            api_key=CLAUDE_KEY,
        )
    )
    assert result.error == AiSettingsErrors.MODEL_UNAVAILABLE
    assert world.repo.items == {}


async def test_claude_without_any_key_is_rejected() -> None:
    world = World()
    result = await world.save().handle(
        SaveAiSettings(user_id=uuid4(), provider=AiProvider.ANTHROPIC, model="claude-sonnet-5-5")
    )
    assert result.error == AiSettingsErrors.KEY_MISSING


async def test_gemini_can_use_the_service_default_key() -> None:
    world, user = World(), uuid4()
    result = await world.save().handle(
        SaveAiSettings(user_id=user, provider=AiProvider.GEMINI, model="gemini-3.5-flash")
    )
    assert result.is_ok
    assert not (await world.repo.find_by_user(user)).has_key(AiProvider.GEMINI)


async def test_binding_matrix() -> None:
    world, user = World(), uuid4()
    # Nothing saved: the default Gemini model on the service key.
    binding = (await world.resolve().handle(ResolveModelBinding(user_id=user))).value
    assert binding == GeminiBinding("gemini-3.1-flash-lite", GEMINI_DEFAULT)
    assert GEMINI_DEFAULT not in repr(binding)

    await world.save().handle(
        SaveAiSettings(
            user_id=user,
            provider=AiProvider.ANTHROPIC,
            model="claude-haiku-5-5",
            api_key=CLAUDE_KEY,
        )
    )
    binding = (await world.resolve().handle(ResolveModelBinding(user_id=user))).value
    assert binding == AnthropicBinding("claude-haiku-5-5", CLAUDE_KEY)

    # Guests always get the defaults, never a user's key.
    guest = (await world.resolve().handle(ResolveModelBinding(user_id=None))).value
    assert isinstance(guest, GeminiBinding)


async def test_an_inference_default_applies_until_the_user_chooses() -> None:
    world, user = World(), uuid4()
    world.defaults = AiDefaults(model="google/gemini-2.5-flash", gemini_api_key=GEMINI_DEFAULT)
    chosen = InferenceFallback("google/gemini-2.5-flash", reason="default")
    for owner in (None, user):
        binding = (await world.resolve().handle(ResolveModelBinding(user_id=owner))).value
        assert binding == chosen

    # The settings window never offers it as a model the user's own key could be saved with.
    view = (
        await GetAiSettingsHandler(world.repo, world.defaults).handle(GetAiSettings(user_id=user))  # type: ignore[arg-type]
    ).value
    assert view.model == "" and view.uses_default

    await world.save().handle(
        SaveAiSettings(
            user_id=user,
            provider=AiProvider.ANTHROPIC,
            model="claude-haiku-5-5",
            api_key=CLAUDE_KEY,
        )
    )
    binding = (await world.resolve().handle(ResolveModelBinding(user_id=user))).value
    assert binding == AnthropicBinding("claude-haiku-5-5", CLAUDE_KEY)


async def test_no_key_anywhere_falls_back_to_inference() -> None:
    world = World(default_gemini_key="")
    binding = (await world.resolve().handle(ResolveModelBinding(user_id=uuid4()))).value
    assert binding == InferenceFallback("google/gemini-2.5-flash", reason="no_key")


def test_key_format_catches_key_for_the_wrong_provider() -> None:
    validator = ProviderKeyFormatValidator()
    wrong = SaveAiSettings(
        user_id=uuid4(), provider=AiProvider.GEMINI, model="m", api_key=CLAUDE_KEY
    )
    right = SaveAiSettings(
        user_id=uuid4(), provider=AiProvider.ANTHROPIC, model="m", api_key=CLAUDE_KEY
    )
    assert validator.validate(wrong) == [AiSettingsErrors.KEY_FORMAT]
    assert validator.validate(right) == []
