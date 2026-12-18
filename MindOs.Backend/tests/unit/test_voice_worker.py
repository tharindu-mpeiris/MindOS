"""Voice worker: how a conversation ends when the user goes quiet."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from types import SimpleNamespace
from typing import Any, cast

from mindos.bootstrap.worker import _handle_silence
from mindos.modules.voice.agent.protocol import CommandResult


class _Session:
    """Records the state handler; has no way to speak, so a spoken check-in would fail."""

    handler: Callable[[Any], None]

    def on(self, _event: str) -> Callable[[Callable[[Any], None]], None]:
        return lambda handler: setattr(self, "handler", handler)


class _Desktop:
    def __init__(self, ok: bool) -> None:
        self.ok = ok
        self.reasons: list[str | None] = []

    async def send(self, command: Any) -> CommandResult:
        self.reasons.append(command.args.reason)
        return CommandResult(ok=self.ok, message="")


async def _go(desktop: _Desktop, *states: str) -> None:
    session = _Session()
    _handle_silence(cast(Any, session), cast(Any, desktop))
    for state in states:
        session.handler(SimpleNamespace(new_state=state))
        await asyncio.sleep(0.01)


async def test_silence_ends_the_conversation_once_without_a_word() -> None:
    desktop = _Desktop(ok=True)
    await _go(desktop, "speaking", "listening", "away", "away")
    assert desktop.reasons == ["idle"]


async def test_an_ending_the_desktop_missed_is_tried_again() -> None:
    desktop = _Desktop(ok=False)
    await _go(desktop, "away", "away")
    assert desktop.reasons == ["idle", "idle"]
