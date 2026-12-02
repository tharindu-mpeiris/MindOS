"""The bridge to the desktop robot: commands out, events in."""

from __future__ import annotations

import logging
from collections.abc import Callable

from livekit import rtc
from pydantic import ValidationError

from mindos.modules.voice.agent.protocol import (
    COMMANDS,
    EVENTS,
    RESULTS,
    RPC_COMMAND,
    RPC_EVENT,
    AuthChangedEvent,
    CommandResult,
    DesktopCommand,
)

_log = logging.getLogger("mindos.voice.desktop")


class DesktopBridge:
    """Sends commands to the desktop participant and receives its events.

    The agent never acts on the desktop directly. Each decision becomes one LiveKit RPC that
    the desktop carries out with its own code, including its access gate, so the sign-in rule
    holds whatever the model says.
    """

    def __init__(self, room: rtc.Room, identity: str, timeout_seconds: float) -> None:
        """Bind to one desktop participant.

        Args:
            room: The conversation's room.
            identity: The desktop's participant identity.
            timeout_seconds: How long a command may take before it counts as failed.
        """
        self._room = room
        self._identity = identity
        self._timeout = timeout_seconds

    async def send(self, command: DesktopCommand) -> CommandResult:
        """Run one command. Never raises: a failure comes back as ``ok=False``.

        A closed app, a step that took too long or an answer in an unexpected shape must
        become something the agent can say, never silence.
        """
        payload = COMMANDS.dump_json(command, exclude_none=True).decode()
        try:
            answer = await self._room.local_participant.perform_rpc(
                destination_identity=self._identity,
                method=RPC_COMMAND,
                payload=payload,
                response_timeout=self._timeout,
            )
            return RESULTS.validate_json(answer)
        except rtc.RpcError as exc:
            _log.warning(
                "desktop command failed", extra={"command": command.kind, "error": exc.message}
            )
            return CommandResult(ok=False, message="The robot app didn't answer.")
        except ValidationError:
            # Desktop and worker out of step on the contract: diagnosable in the logs, never
            # shown to the model as if it were a real answer.
            _log.exception("desktop sent a malformed answer", extra={"command": command.kind})
            return CommandResult(ok=False, message="The robot app sent an unexpected answer.")

    def on_auth_changed(self, handler: Callable[[AuthChangedEvent], None]) -> None:
        """Call ``handler`` whenever the desktop reports a sign-in or sign-out.

        Args:
            handler: Receives each validated event.
        """

        async def receive(data: rtc.RpcInvocationData) -> str:
            if data.caller_identity != self._identity:
                raise rtc.RpcError(rtc.RpcError.ErrorCode.APPLICATION_ERROR, "Unknown caller.")
            try:
                event = EVENTS.validate_json(data.payload)
            except ValidationError as exc:
                raise rtc.RpcError(rtc.RpcError.ErrorCode.APPLICATION_ERROR, "Bad event.") from exc
            handler(event)
            return '{"ok":true}'

        self._room.local_participant.register_rpc_method(RPC_EVENT, receive)
