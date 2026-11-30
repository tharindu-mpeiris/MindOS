"""Contract test: the worker agrees with the shared voice protocol examples.

The browser half is `npm run test:contract` in MindOs.UI. Between them, a
command the agent can send is one the browser accepts, and a result the
browser can send is one the agent understands.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, cast

import pytest
from pydantic import ValidationError

from app.assistant import MindOSAssistant
from app.browser import BrowserBridge
from app.metadata import VoiceJobMetadata
from app.protocol import COMMANDS, RESULTS, RPC_METHOD, CommandResult, VoiceCommand

EXAMPLES = json.loads(
    (Path(__file__).parents[2] / "contracts" / "voice-protocol.examples.json").read_text("utf-8")
)


def test_the_rpc_method_matches_the_contract() -> None:
    assert EXAMPLES["rpcMethod"] == RPC_METHOD


@pytest.mark.parametrize("command", EXAMPLES["valid"]["commands"])
def test_every_valid_command_is_accepted(command: Any) -> None:
    COMMANDS.validate_python(command)


@pytest.mark.parametrize("command", EXAMPLES["invalid"]["commands"])
def test_every_invalid_command_is_refused(command: Any) -> None:
    with pytest.raises(ValidationError):
        COMMANDS.validate_python(command)


@pytest.mark.parametrize("result", EXAMPLES["valid"]["results"])
def test_every_valid_result_is_understood(result: Any) -> None:
    RESULTS.validate_json(json.dumps(result))


class _RecordingBridge:
    """Stands in for the browser and keeps every command the tools send."""

    def __init__(self) -> None:
        self.sent: list[VoiceCommand] = []

    async def send(self, command: VoiceCommand, timeout: float | None = None) -> CommandResult:
        self.sent.append(command)
        return {"ok": True, "message": "Done."}


class _FakeRunContext:
    """The two RunContext features the tools use, without a live session."""

    @asynccontextmanager
    async def with_filler(self, *_args: object, **_kwargs: object) -> AsyncIterator[None]:
        yield

    async def wait_for_playout(self) -> None:
        return None


async def test_every_command_the_tools_send_satisfies_the_contract() -> None:
    bridge = _RecordingBridge()
    agent = MindOSAssistant(
        bridge=cast(BrowserBridge, bridge),
        meta=VoiceJobMetadata.model_validate({"userIdentity": "user-1"}),
        filler_delay=1.0,
    )
    ctx: Any = _FakeRunContext()

    await agent.look_at_screen(ctx)
    await agent.app_action(ctx, name="mission.advance")
    await agent.app_action(ctx, name="mission.abort", arguments="{}", confirmed=True)
    await agent.click(ctx, target="e1")
    await agent.click(ctx, target="Sign out", confirmed=True)
    await agent.type_text(ctx, target="Title", text="Recon", submit=True)
    await agent.choose_option(ctx, target="Accent", option="Cyan")
    await agent.set_switch(ctx, target="Map routes", on=True)
    await agent.press_key(ctx, key="Escape")
    await agent.scroll(ctx, direction="down")
    await agent.end_conversation(ctx)

    assert len(bridge.sent) == 11
    for command in bridge.sent:
        COMMANDS.validate_python(command)


async def test_a_malformed_action_argument_never_reaches_the_browser() -> None:
    bridge = _RecordingBridge()
    agent = MindOSAssistant(
        bridge=cast(BrowserBridge, bridge),
        meta=VoiceJobMetadata.model_validate({"userIdentity": "user-1"}),
        filler_delay=1.0,
    )
    ctx: Any = _FakeRunContext()

    answer = await agent.app_action(ctx, name="mission.advance", arguments="[1, 2]")

    assert answer.startswith("FAILED")
    assert bridge.sent == []
