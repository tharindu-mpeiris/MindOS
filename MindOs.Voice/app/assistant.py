"""The MindOS agent and its tools.

Every tool is one browser command. The browser enforces the safety rules —
dangerous steps need `confirmed`, secret fields refuse typing — so a model
that skips them still cannot get past them.
"""

from __future__ import annotations

import json
import logging
import random
from typing import Annotated, Any

from livekit.agents import Agent, RunContext, function_tool, llm
from pydantic import Field

from .browser import BrowserBridge
from .metadata import VoiceJobMetadata
from .persona import build_instructions
from .protocol import (
    ActionCommand,
    ClickCommand,
    KeyName,
    ScrollDirection,
    VoiceCommand,
    describe_screen,
    tool_answer,
)

logger = logging.getLogger("mindos.voice.assistant")

#: How long the per-turn screen read may take before the turn goes ahead
#: without it. Reading the screen is local to the browser and normally takes
#: tens of milliseconds; a stalled tab must not stall the conversation.
SCREEN_READ_TIMEOUT_SECONDS = 1.5

# Spoken only when a step is genuinely slow. Short and varied, the way a
# person fills a pause, and never the same line twice in a row.
_FIRST_FILLERS = ("One sec.", "Okay, on it.", "Just a moment.", "Hang on.", "Working on it.")
_LATER_FILLERS = ("Still going.", "Nearly there.", "Bear with me a second.")


class MindOSAssistant(Agent):
    """Talks with the user and operates the app through their browser."""

    def __init__(
        self, *, bridge: BrowserBridge, meta: VoiceJobMetadata, filler_delay: float
    ) -> None:
        super().__init__(instructions=build_instructions(meta))
        self._bridge = bridge
        self._filler_delay = filler_delay
        self._last_filler = ""

    async def on_user_turn_completed(
        self, turn_ctx: llm.ChatContext, new_message: llm.ChatMessage
    ) -> None:
        """Ground every turn in the screen as it is right now.

        Injected into this turn's context only, not the stored history: the
        model always reasons from the current screen, the history stays a
        clean record of what was said, and the model does not spend a tool
        round trip (and a second of silence) on look_at_screen first.
        """
        result = await self._bridge.send({"kind": "screen"}, timeout=SCREEN_READ_TIMEOUT_SECONDS)
        screen = describe_screen(result.get("screen"))
        if screen:
            turn_ctx.add_message(
                role="assistant",
                content=f"(Context, not spoken — the user's screen right now)\n{screen}",
            )

    # ── Tools ────────────────────────────────────────────────────────────────

    @function_tool
    async def look_at_screen(self, context: RunContext[None]) -> str:
        """Read the user's screen again: state, page, dialogs, messages, app actions and every
        control with a ref. Only needed if the screen may have changed since the turn began."""
        return tool_answer(await self._bridge.send({"kind": "screen"}))

    @function_tool
    async def app_action(
        self,
        context: RunContext[None],
        name: Annotated[str, Field(description="An action name listed under APP ACTIONS.")],
        arguments: Annotated[
            str,
            Field(
                description='The action\'s arguments as a JSON object, such as {"objective": "2", '
                '"status": "done"}. Use {} when it takes none.'
            ),
        ] = "{}",
        confirmed: Annotated[
            bool, Field(description="True only after the user clearly said yes to this exact step.")
        ] = False,
    ) -> str:
        """Run an APP ACTION listed on the current screen. Prefer these over clicking and typing
        whenever one fits — they act on live data and are exact."""
        try:
            args: Any = json.loads(arguments or "{}")
        except json.JSONDecodeError:
            return 'FAILED: arguments must be a JSON object, such as {"status": "done"}.'
        if not isinstance(args, dict):
            return "FAILED: arguments must be a JSON object."

        action: ActionCommand = {"kind": "action", "name": name, "args": args}
        if confirmed:
            action["confirmed"] = True
        return await self._run(context, action)

    @function_tool
    async def click(
        self,
        context: RunContext[None],
        target: Annotated[str, Field(description="The control's ref (preferred) or visible name.")],
        confirmed: Annotated[
            bool, Field(description="True only after the user said yes to a DANGER control.")
        ] = False,
    ) -> str:
        """Click a button, link, tab or menu item."""
        click: ClickCommand = {"kind": "click", "target": target}
        if confirmed:
            click["confirmed"] = True
        return await self._run(context, click)

    @function_tool
    async def type_text(
        self,
        context: RunContext[None],
        target: Annotated[str, Field(description="The field's ref (preferred) or label.")],
        text: Annotated[str, Field(description="The full text the field should contain.")],
        submit: Annotated[
            bool, Field(description="Press Enter afterwards to submit the form.")
        ] = False,
    ) -> str:
        """Replace the text in a field. Never for fields marked USER-MUST-TYPE."""
        return await self._run(
            context, {"kind": "fill", "target": target, "value": text, "submit": submit}
        )

    @function_tool
    async def choose_option(
        self,
        context: RunContext[None],
        target: Annotated[str, Field(description="The dropdown's ref or label.")],
        option: Annotated[str, Field(description="The option to choose, as shown.")],
    ) -> str:
        """Choose an option in a dropdown."""
        return await self._run(context, {"kind": "select", "target": target, "option": option})

    @function_tool
    async def set_switch(
        self,
        context: RunContext[None],
        target: Annotated[str, Field(description="The checkbox or switch's ref or label.")],
        on: Annotated[bool, Field(description="True to turn it on, false to turn it off.")],
    ) -> str:
        """Turn a checkbox or switch on or off."""
        return await self._run(context, {"kind": "check", "target": target, "checked": on})

    @function_tool
    async def press_key(
        self,
        context: RunContext[None],
        key: Annotated[
            KeyName, Field(description="Enter submits, Escape closes a dialog or menu.")
        ],
    ) -> str:
        """Press a key in the focused control."""
        return await self._run(context, {"kind": "key", "key": key})

    @function_tool
    async def scroll(
        self,
        context: RunContext[None],
        direction: Annotated[ScrollDirection, Field(description="Which way to scroll.")],
    ) -> str:
        """Scroll the page to reveal more of it."""
        return await self._run(context, {"kind": "scroll", "direction": direction})

    @function_tool
    async def end_conversation(self, context: RunContext[None]) -> str:
        """End the voice conversation when the user is done. Say a short goodbye first."""
        # Let the goodbye finish playing before the browser leaves the room;
        # cutting it off mid-word is the least human way to hang up.
        await context.wait_for_playout()
        await self._bridge.send({"kind": "end", "reason": "goodbye"})
        return "The conversation is ending."

    # ── Helpers ──────────────────────────────────────────────────────────────

    async def _run(self, context: RunContext[None], command: VoiceCommand) -> str:
        """Send a command, filling a slow step with a short spoken cue."""
        async with context.with_filler(
            self._filler, delay=self._filler_delay, interval=5.0, max_steps=2
        ):
            result = await self._bridge.send(command)
        return tool_answer(result)

    def _filler(self, step: int) -> str:
        pool = [
            line
            for line in (_FIRST_FILLERS if step == 0 else _LATER_FILLERS)
            if line != self._last_filler
        ]
        self._last_filler = random.choice(pool)
        return self._last_filler
