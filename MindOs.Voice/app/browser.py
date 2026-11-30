"""The bridge to the user's browser tab.

The model never touches the app directly. Each decision becomes one LiveKit
RPC to the user's participant, which carries it out with the app's own code —
so validation, confirmations and permissions are exactly those of the UI.
"""

from __future__ import annotations

import json
import logging

from livekit import rtc
from pydantic import ValidationError

from .protocol import RESULTS, RPC_METHOD, CommandResult, VoiceCommand

logger = logging.getLogger("mindos.voice.browser")


class BrowserBridge:
    """Sends commands to one participant and returns its answers."""

    def __init__(self, room: rtc.Room, identity: str, timeout_seconds: float) -> None:
        self._room = room
        self._identity = identity
        self._timeout = timeout_seconds

    async def send(self, command: VoiceCommand, timeout: float | None = None) -> CommandResult:
        """Run one command. Never raises: a failure comes back as ``ok: False``.

        A closed tab, a reload, a step that ran too long or an answer in an
        unexpected shape must turn into something the agent can say — never
        into silence, and never into a half-read result the model trusts.
        """
        try:
            answer = await self._room.local_participant.perform_rpc(
                destination_identity=self._identity,
                method=RPC_METHOD,
                payload=json.dumps(command),
                response_timeout=timeout or self._timeout,
            )
            return RESULTS.validate_json(answer)
        except rtc.RpcError as exc:
            logger.warning("command %s failed: %s", command["kind"], exc.message)
            return {"ok": False, "message": f"The app did not answer ({exc.message})."}
        except ValidationError as exc:
            # A client and worker out of step on the contract. Logged with the
            # validation detail so the drift is diagnosable, never shown to
            # the model as if it were the screen.
            logger.error("command %s got a malformed answer: %s", command["kind"], exc)
            return {"ok": False, "message": "The app sent back an answer in an unexpected shape."}
