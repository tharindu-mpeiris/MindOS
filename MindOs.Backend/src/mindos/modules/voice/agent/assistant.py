"""The MindOS agent and its tools.

Every tool is one desktop action. The desktop's access gate decides whether it runs; this class
turns the answer into words the model can act on, including the sign-in question.
"""

from __future__ import annotations

import random
from typing import Annotated

from livekit.agents import Agent, RunContext, function_tool
from pydantic import Field

from mindos.modules.voice.agent.desktop import DesktopBridge
from mindos.modules.voice.agent.metadata import VoiceJobMetadata
from mindos.modules.voice.agent.persona import build_instructions
from mindos.modules.voice.agent.protocol import (
    ACTIONS,
    ActionCommand,
    ActionName,
    CommandResult,
    Corner,
    action,
)
from mindos.modules.voice.domain import SessionMode

# Spoken only when a step is genuinely slow; varied, never the same line twice in a row.
_FILLERS = ("One sec.", "Okay, on it.", "Just a moment.", "Hang on.")


def tool_answer(name: ActionName, result: CommandResult) -> str:
    """Turn a desktop answer into what the model reads.

    A ``sign_in_required`` answer carries an explicit instruction, so the model asks the
    sign-in question instead of claiming success or retrying.

    Args:
        name: The action that was attempted.
        result: The desktop's answer.

    Returns:
        A short status line for the model.
    """
    if result.status == "sign_in_required":
        reason = result.reason or ACTIONS[name].reason or "do that"
        return (
            f"SIGN-IN REQUIRED to {reason}. Tell the user they need to sign in first to {reason}, "
            "and ask whether to open the sign-in window. Only if they say yes, call open_sign_in "
            f'with resume="{name}".'
        )
    if result.status == "cancelled":
        return f"CANCELLED: {result.message}"
    return ("OK: " if result.ok else "FAILED: ") + result.message


class MindOSAssistant(Agent):
    """Talks with the user and acts on their desktop through the robot app."""

    def __init__(
        self, *, desktop: DesktopBridge, meta: VoiceJobMetadata, filler_delay: float
    ) -> None:
        """Create the agent for one conversation.

        Args:
            desktop: Sends actions to the robot app.
            meta: Who the conversation is with.
            filler_delay: Seconds a step may run before a filler line is spoken.
        """
        super().__init__(instructions=build_instructions(meta))
        self._desktop = desktop
        self._filler_delay = filler_delay
        self._last_filler = ""
        self.signed_in = meta.mode is SessionMode.SIGNED_IN

    # ── Tools ────────────────────────────────────────────────────────────────

    @function_tool
    async def open_ai_settings(self, context: RunContext[None]) -> str:
        """Open the AI settings window, where the user chooses Claude or Gemini and a model.

        Needs the user to be signed in; if they aren't, the answer says so.
        """
        return await self._run(context, "open_ai_settings", action("open_ai_settings"))

    @function_tool
    async def open_sign_in(
        self,
        context: RunContext[None],
        resume: Annotated[
            ActionName | None,
            Field(description="The action to carry on with after sign-in, e.g. open_ai_settings."),
        ] = None,
    ) -> str:
        """Open the sign-in window. Call only after the user agreed to sign in."""
        return await self._run(context, "open_sign_in", action("open_sign_in", resume=resume))

    @function_tool
    async def sign_out(
        self,
        context: RunContext[None],
        confirmed: Annotated[
            bool, Field(description="True only after the user clearly said yes to signing out.")
        ] = False,
    ) -> str:
        """Sign the user out of MindOS on this computer. Ask first."""
        if not confirmed:
            return "NEEDS CONFIRMATION: ask the user whether to sign them out, then call again."
        return await self._run(context, "sign_out", action("sign_out", confirmed=True))

    @function_tool
    async def hide_robot(self, context: RunContext[None]) -> str:
        """Hide the robot. It comes back with Ctrl+Shift+M; tell the user that."""
        await context.wait_for_playout()
        return await self._run(context, "hide_robot", action("hide_robot"))

    @function_tool
    async def move_robot(
        self,
        context: RunContext[None],
        corner: Annotated[Corner, Field(description="Which corner of the screen to move to.")],
    ) -> str:
        """Move the robot to a corner of the screen."""
        return await self._run(context, "move_robot", action("move_robot", corner=corner))

    @function_tool
    async def end_conversation(self, context: RunContext[None]) -> str:
        """End the conversation when the user is done. Say a short goodbye first."""
        # Let the goodbye finish before the desktop leaves the room.
        await context.wait_for_playout()
        await self._desktop.send(action("end", reason="goodbye"))
        return "The conversation is ending."

    # ── Helpers ──────────────────────────────────────────────────────────────

    async def _run(
        self, context: RunContext[None], name: ActionName, command: ActionCommand
    ) -> str:
        async with context.with_filler(self._filler, delay=self._filler_delay, max_steps=1):
            result = await self._desktop.send(command)
        return tool_answer(name, result)

    def _filler(self, step: int) -> str:
        pool = [line for line in _FILLERS if line != self._last_filler]
        self._last_filler = random.choice(pool)  # noqa: S311 - not security-relevant
        return self._last_filler
