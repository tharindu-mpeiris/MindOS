"""Voice agent: the desktop contract, sign-in answers, persona, metadata and model selection."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, cast, get_args
from uuid import uuid4

import pytest
from pydantic import ValidationError

from mindos.modules.ai_settings.contracts import AnthropicBinding, GeminiBinding, InferenceFallback
from mindos.modules.voice.agent.assistant import MindOSAssistant, tool_answer
from mindos.modules.voice.agent.metadata import MissingMetadataError, parse_metadata
from mindos.modules.voice.agent.persona import build_instructions, greeting_instructions
from mindos.modules.voice.agent.pipeline import AgentTuning, language_model, with_fallback
from mindos.modules.voice.agent.protocol import (
    ACTIONS,
    COMMANDS,
    EVENTS,
    RESULTS,
    RPC_COMMAND,
    RPC_EVENT,
    Activity,
    CommandResult,
    action,
)
from mindos.modules.voice.application.features.get_session_owner.handler import (
    GetSessionOwnerHandler,
)
from mindos.modules.voice.application.features.get_session_owner.query import GetSessionOwner
from mindos.modules.voice.domain import SessionMode, VoiceErrors, VoiceSession
from tests.fakes import FakeClock, VoiceSessionRepo

CONTRACT: dict[str, Any] = json.loads(
    (Path(__file__).parents[3] / "contracts" / "desktop-protocol.json").read_text("utf-8")
)
TUNING = AgentTuning(
    livekit_url="wss://x.livekit.cloud", livekit_api_key="k", livekit_api_secret="s"
)


# ── Contract ────────────────────────────────────────────────────────────────


def test_rpc_methods_and_action_catalogue_match_the_contract() -> None:
    assert CONTRACT["rpc"] == {"command": RPC_COMMAND, "event": RPC_EVENT}
    catalogue = {name: policy.model_dump(exclude_none=True) for name, policy in ACTIONS.items()}
    assert catalogue == CONTRACT["actions"]
    assert [*get_args(Activity.__value__)] == [*CONTRACT["activities"], "stop"]


@pytest.mark.parametrize("command", CONTRACT["valid"]["commands"])
def test_valid_commands_are_accepted(command: Any) -> None:
    COMMANDS.validate_python(command)


@pytest.mark.parametrize("command", CONTRACT["invalid"]["commands"])
def test_invalid_commands_are_refused(command: Any) -> None:
    with pytest.raises(ValidationError):
        COMMANDS.validate_python(command)


@pytest.mark.parametrize("result", CONTRACT["valid"]["results"])
def test_valid_results_are_accepted(result: Any) -> None:
    RESULTS.validate_python(result)


@pytest.mark.parametrize("result", CONTRACT["invalid"]["results"])
def test_invalid_results_are_refused(result: Any) -> None:
    with pytest.raises(ValidationError):
        RESULTS.validate_python(result)


@pytest.mark.parametrize("event", CONTRACT["valid"]["events"])
def test_valid_events_are_accepted(event: Any) -> None:
    EVENTS.validate_python(event)


@pytest.mark.parametrize("event", CONTRACT["invalid"]["events"])
def test_invalid_events_are_refused(event: Any) -> None:
    with pytest.raises(ValidationError):
        EVENTS.validate_python(event)


def test_commands_the_agent_builds_are_on_the_wire_contract() -> None:
    built = action("open_sign_in", resume="open_ai_settings", corner=None)
    wire = json.loads(COMMANDS.dump_json(built, exclude_none=True))
    assert wire == {
        "kind": "action",
        "name": "open_sign_in",
        "args": {"resume": "open_ai_settings"},
    }
    assert wire in CONTRACT["valid"]["commands"]


class _Desktop:
    """Records what the agent sends."""

    def __init__(self) -> None:
        self.sent: list[Any] = []

    async def send(self, command: Any) -> CommandResult:
        self.sent.append(json.loads(COMMANDS.dump_json(command, exclude_none=True)))
        return CommandResult(ok=True, message="Walking there now.")


class _Context:
    """The one part of ``RunContext`` the tools use."""

    @asynccontextmanager
    async def with_filler(self, *_: Any, **__: Any) -> AsyncIterator[None]:
        yield


@pytest.mark.parametrize(
    ("given", "args"),
    [
        ({"place": "cursor"}, {"place": "cursor"}),
        ({"direction": "left"}, {"direction": "left"}),
        ({"x": 25.0, "y": 130.0}, {"x": 25.0, "y": 100.0}),
    ],
)
async def test_move_robot_sends_where_to_walk(given: Any, args: Any) -> None:
    desktop = _Desktop()
    agent = MindOSAssistant(desktop=cast(Any, desktop), meta=_meta(), filler_delay=1)
    answer = await agent.move_robot(cast(Any, _Context()), **given)
    assert answer == "OK: Walking there now."
    assert desktop.sent == [{"kind": "action", "name": "move_robot", "args": args}]


async def test_move_robot_asks_when_it_has_nowhere_to_go() -> None:
    desktop = _Desktop()
    agent = MindOSAssistant(desktop=cast(Any, desktop), meta=_meta(), filler_delay=1)
    assert (await agent.move_robot(cast(Any, _Context()))).startswith("NEEDS A PLACE")
    assert desktop.sent == []


async def test_do_activity_acts_it_out_and_only_singing_asks_for_a_song() -> None:
    desktop = _Desktop()
    agent = MindOSAssistant(desktop=cast(Any, desktop), meta=_meta(), filler_delay=1)
    dance = await agent.do_activity(cast(Any, _Context()), activity="dance")
    song = await agent.do_activity(cast(Any, _Context()), activity="sing")
    assert [command["args"] for command in desktop.sent] == [
        {"activity": "dance"},
        {"activity": "sing"},
    ]
    assert "Now sing" not in dance
    assert song.startswith(dance) and "make up yourself" in song


# ── Sign-in answers ─────────────────────────────────────────────────────────


def test_sign_in_required_tells_the_model_to_ask_and_resume() -> None:
    answer = tool_answer(
        "open_ai_settings",
        CommandResult(
            ok=False, message="x", status="sign_in_required", reason="change AI settings"
        ),
    )
    assert answer.startswith("SIGN-IN REQUIRED to change AI settings")
    assert 'resume="open_ai_settings"' in answer


def test_plain_answers() -> None:
    assert tool_answer("hide_robot", CommandResult(ok=True, message="Hidden.")) == "OK: Hidden."
    assert tool_answer("end", CommandResult(ok=False, message="No.")) == "FAILED: No."


# ── Persona and metadata ────────────────────────────────────────────────────


def _meta(**fields: Any) -> Any:
    base = {"voiceSessionId": str(uuid4()), "userIdentity": "desktop-1"}
    return parse_metadata(json.dumps(base | fields))


def test_metadata_defaults_and_rejection() -> None:
    meta = _meta(locale="si-LK")
    assert meta.mode is SessionMode.GUEST and meta.language == "si"
    with pytest.raises(MissingMetadataError):
        parse_metadata('{"userIdentity": "x"}')


def test_persona_mentions_sign_in_only_for_settings() -> None:
    prompt = build_instructions(_meta(userName="Ada", locale="fr-FR"))
    assert "Talking with you never needs an account" in prompt
    assert "Ada" in prompt and "fr-FR" in prompt


def test_greeting_uses_local_time_and_never_asks_to_sign_in() -> None:
    meta = _meta(timeZone="Asia/Colombo")
    text = greeting_instructions(meta, now=datetime(2026, 12, 1, 14, 0, tzinfo=UTC))
    assert "evening" in text  # 14:00 UTC is 19:30 in Colombo
    assert "don't mention signing in" in text


# ── Model selection ─────────────────────────────────────────────────────────


def test_each_binding_builds_its_provider() -> None:
    gemini = language_model(GeminiBinding("gemini-3.1-flash-lite", "AIza-test"), TUNING, guest=True)
    claude = language_model(
        AnthropicBinding("claude-haiku-5-5", "sk-ant-test"), TUNING, guest=False
    )
    fallback = language_model(
        InferenceFallback("google/gemini-2.5-flash", "no_key"), TUNING, guest=True
    )
    assert type(gemini).__module__.startswith("livekit.plugins.google")
    assert type(claude).__module__.startswith("livekit.plugins.anthropic")
    assert type(fallback).__module__.startswith("livekit.agents.inference")
    assert gemini.model == "gemini-3.1-flash-lite" and claude.model == "claude-haiku-5-5"


def test_chosen_models_get_a_fallback_and_the_fallback_does_not() -> None:
    gemini = language_model(GeminiBinding("gemini-3.1-flash-lite", "AIza-test"), TUNING, guest=True)
    wrapped = with_fallback(gemini, TUNING)
    assert type(wrapped).__name__ == "FallbackAdapter"
    fallback = language_model(
        InferenceFallback("google/gemini-2.5-flash", "no_key"), TUNING, guest=True
    )
    assert with_fallback(fallback, TUNING) is fallback
    # An Inference default is a chosen model like any other: another one backs it up.
    other = language_model(InferenceFallback("openai/gpt-4.1-mini", "default"), TUNING, guest=True)
    assert type(with_fallback(other, TUNING)).__name__ == "FallbackAdapter"


def test_gemini_gets_a_deadline_it_accepts() -> None:
    # Gemini answers 400 to any deadline under 10 s, which silently sent every reply to the backup.
    assert TUNING.llm_timeout_ms >= 10_000


# ── Session owner (model resolution reads the database, not the token) ─────


async def test_session_owner_follows_claims() -> None:
    clock, repo, user = FakeClock(), VoiceSessionRepo(), uuid4()
    guest = VoiceSession.provision(
        mode=SessionMode.GUEST,
        user_id=None,
        device_id="device-1234",
        locale="en",
        time_zone=None,
        now=clock.now(),
        lifetime=timedelta(minutes=30),
    )
    await repo.add(guest)
    handler = GetSessionOwnerHandler(repo)  # type: ignore[arg-type]

    assert (await handler.handle(GetSessionOwner(session_id=guest.id))).value.user_id is None
    guest.claim(user, "device-1234", clock.now(), timedelta(hours=1))
    assert (await handler.handle(GetSessionOwner(session_id=guest.id))).value.user_id == user
    missing = await handler.handle(GetSessionOwner(session_id=uuid4()))
    assert missing.error == VoiceErrors.SESSION_NOT_FOUND
