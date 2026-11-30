"""The browser contract, and how a screen is described to the model.

Mirrors `MindOs.UI/src/features/voice/lib/protocol.ts`. The single source of
truth is `contracts/voice-protocol.examples.json`: both sides test against it
(tests/test_contract.py here, `npm run test:contract` there), so a renamed
field fails a test instead of failing silently in a live conversation.

Each side validates what it *receives*. The browser refuses malformed
commands; this module validates every result before the model sees it.
Commands sent from here are typed, so mypy catches a wrong field at the call
site and the contract test catches drift from the browser.
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal, NotRequired

from pydantic import ConfigDict, Field, TypeAdapter, with_config

# typing_extensions, not typing: pydantic cannot validate a typing.TypedDict
# on Python 3.11, which this worker still supports.
from typing_extensions import TypedDict

#: The RPC method both sides register.
RPC_METHOD = "mindos.command"

#: Longest screen description handed to the model, so one busy page cannot
#: flood its context or slow every turn.
MAX_SCREEN_CHARS = 6000

#: Longest action data echoed to the model.
MAX_DATA_CHARS = 2000


class ScreenElement(TypedDict):
    ref: str
    role: str
    name: str
    value: NotRequired[str]
    options: NotRequired[list[str]]
    checked: NotRequired[bool]
    disabled: NotRequired[bool]
    danger: NotRequired[bool]
    manualOnly: NotRequired[bool]


class ScreenAction(TypedDict):
    name: str
    description: str
    params: dict[str, str]


class ScreenSnapshot(TypedDict):
    title: str
    path: str
    dialog: NotRequired[str]
    headings: list[str]
    messages: list[str]
    context: list[str]
    elements: list[ScreenElement]
    truncated: bool
    actions: list[ScreenAction]


class CommandResult(TypedDict):
    ok: bool
    message: str
    screen: NotRequired[ScreenSnapshot]
    needsConfirmation: NotRequired[str]
    data: NotRequired[Any]


ScrollDirection = Literal["up", "down", "top", "bottom"]
KeyName = Literal["Enter", "Escape", "Tab"]

# ── Commands (agent → browser) ───────────────────────────────────────────────
# Strict and closed: "yes" is never coerced to True, and an unknown field is
# an error, exactly as the browser's parseVoiceCommand treats them.

_COMMAND_CONFIG = ConfigDict(extra="forbid", strict=True)

#: A non-blank string — a target or name the browser can resolve.
Target = Annotated[str, Field(pattern=r"\S")]


@with_config(_COMMAND_CONFIG)
class ScreenCommand(TypedDict):
    kind: Literal["screen"]


@with_config(_COMMAND_CONFIG)
class ClickCommand(TypedDict):
    kind: Literal["click"]
    target: Target
    confirmed: NotRequired[bool]


@with_config(_COMMAND_CONFIG)
class FillCommand(TypedDict):
    kind: Literal["fill"]
    target: Target
    value: str
    submit: NotRequired[bool]


@with_config(_COMMAND_CONFIG)
class SelectCommand(TypedDict):
    kind: Literal["select"]
    target: Target
    option: Target


@with_config(_COMMAND_CONFIG)
class CheckCommand(TypedDict):
    kind: Literal["check"]
    target: Target
    checked: bool


@with_config(_COMMAND_CONFIG)
class KeyCommand(TypedDict):
    kind: Literal["key"]
    key: KeyName


@with_config(_COMMAND_CONFIG)
class ScrollCommand(TypedDict):
    kind: Literal["scroll"]
    direction: ScrollDirection


@with_config(_COMMAND_CONFIG)
class ActionCommand(TypedDict):
    kind: Literal["action"]
    name: Target
    args: NotRequired[dict[str, Any]]
    confirmed: NotRequired[bool]


@with_config(_COMMAND_CONFIG)
class EndCommand(TypedDict):
    kind: Literal["end"]
    reason: NotRequired[str]


VoiceCommand = Annotated[
    ScreenCommand
    | ClickCommand
    | FillCommand
    | SelectCommand
    | CheckCommand
    | KeyCommand
    | ScrollCommand
    | ActionCommand
    | EndCommand,
    Field(discriminator="kind"),
]

#: Validates a command against the contract (used by the contract test).
COMMANDS: TypeAdapter[VoiceCommand] = TypeAdapter(VoiceCommand)

#: Validates what the browser sends back. Open to extra fields, so a client
#: that adds one does not break an older worker.
RESULTS: TypeAdapter[CommandResult] = TypeAdapter(CommandResult)


def describe_screen(screen: ScreenSnapshot | None) -> str:
    """A compact, model-friendly text form of the screen.

    Order matters: what the page *means* (context) comes first, then where
    the user is, then the controls. A model reads the top of a long block
    most reliably, and meaning is what most questions need.
    """
    if not screen:
        return ""

    lines: list[str] = []
    lines.extend(f"STATE: {line}" for line in screen.get("context", []))
    lines.append(f"PAGE: {screen.get('title', '')} ({screen.get('path', '/')})")

    if dialog := screen.get("dialog"):
        lines.append(f"OPEN DIALOG: {dialog} — act inside it, or press Escape to close it")
    if headings := screen.get("headings"):
        lines.append("HEADINGS: " + " | ".join(headings))
    if messages := screen.get("messages"):
        lines.append("MESSAGES ON SCREEN: " + " | ".join(messages))

    if actions := screen.get("actions"):
        lines.append("APP ACTIONS (prefer these via app_action):")
        lines.extend(_describe_action(action) for action in actions)

    lines.append('CONTROLS (ref role "name" [state]):')
    lines.extend(_describe_element(element) for element in screen.get("elements", []))

    if screen.get("truncated"):
        lines.append("(more controls exist; scroll to see them)")

    text = "\n".join(lines)
    return text if len(text) <= MAX_SCREEN_CHARS else text[:MAX_SCREEN_CHARS] + "\n(cut)"


def _describe_action(action: ScreenAction) -> str:
    params = action.get("params") or {}
    args = ", ".join(f"{name}: {hint}" for name, hint in params.items())
    return f"- {action['name']}({args}) — {action['description']}"


def _describe_element(element: ScreenElement) -> str:
    state: list[str] = []
    if value := element.get("value"):
        state.append(f'value="{value}"')
    if options := element.get("options"):
        state.append("options=" + "/".join(options[:12]))
    if "checked" in element:
        state.append("on" if element["checked"] else "off")
    if element.get("disabled"):
        state.append("disabled")
    if element.get("danger"):
        state.append("DANGER")
    if element.get("manualOnly"):
        state.append("USER-MUST-TYPE")

    suffix = f" [{' '.join(state)}]" if state else ""
    return f'{element["ref"]} {element["role"]} "{element["name"]}"{suffix}'


def tool_answer(result: CommandResult) -> str:
    """What a tool returns to the model: the outcome, then the screen as it is now.

    Returning the fresh screen with every answer is what lets the model chain
    steps (type, then click Start) without spending a turn looking again.
    """
    parts = [("OK: " if result.get("ok") else "FAILED: ") + result.get("message", "")]

    if question := result.get("needsConfirmation"):
        parts.append(
            f'NEEDS CONFIRMATION: ask the user "{question}" and repeat the step with '
            "confirmed=true only after a clear yes."
        )

    if "data" in result:
        parts.append("DATA: " + json.dumps(result["data"], ensure_ascii=False)[:MAX_DATA_CHARS])

    if screen := describe_screen(result.get("screen")):
        parts.append(screen)

    return "\n".join(parts)
