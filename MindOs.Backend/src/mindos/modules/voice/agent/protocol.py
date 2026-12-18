"""The RPC contract with the desktop robot, and the catalogue of robot actions.

Mirrors ``MindOs.Desktop/src/shared/desktop-protocol.ts``. The single source of truth is
``contracts/desktop-protocol.json``; both sides test against it, so a renamed field fails a test
rather than a live conversation.

Each side validates what it *receives*: the desktop refuses malformed commands, and this
module validates every result and event before the agent acts on it.
"""

from __future__ import annotations

from typing import Annotated, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

#: Agent → desktop: run a command and answer.
RPC_COMMAND: Final = "mindos.command"
#: Desktop → agent: something changed (for example, the user signed in).
RPC_EVENT: Final = "mindos.event"

type ActionName = Literal[
    "open_sign_in",
    "hide_robot",
    "move_robot",
    "do_activity",
    "end",
    "open_ai_settings",
    "sign_out",
]
type Corner = Literal["top_left", "top_right", "bottom_left", "bottom_right"]
#: Where the robot can walk by name; ``cursor`` is beside the mouse pointer.
type Place = Literal[
    "top_left",
    "top_right",
    "bottom_left",
    "bottom_right",
    "top",
    "bottom",
    "left",
    "right",
    "center",
    "cursor",
]
type Direction = Literal["left", "right", "up", "down"]
#: A position as a percentage of the screen's width or height.
type Percent = Annotated[float, Field(ge=0, le=100)]
#: What the robot can act out with its body; ``stop`` ends whatever it's doing.
type Activity = Literal[
    "dance",
    "sing",
    "jump",
    "roll",
    "sleep",
    "wave",
    "bow",
    "clap",
    "cheer",
    "laugh",
    "cry",
    "exercise",
    "stretch",
    "spin",
    "sit",
    "run",
    "swim",
    "box",
    "yoga",
    "meditate",
    "eat",
    "drink",
    "read",
    "work",
    "play_guitar",
    "stop",
]
type Access = Literal["open", "signedIn"]


class ActionPolicy(BaseModel):
    """Whether an action needs sign-in, and the reason the robot gives when it does."""

    model_config = ConfigDict(frozen=True)

    access: Access
    reason: str | None = None


#: Every robot action and its access level: the Python half of the catalogue in
#: contracts/desktop-protocol.json. The desktop's access gate enforces it; the agent uses it
#: to explain what needs sign-in.
ACTIONS: Final[dict[str, ActionPolicy]] = {
    "open_sign_in": ActionPolicy(access="open"),
    "hide_robot": ActionPolicy(access="open"),
    "move_robot": ActionPolicy(access="open"),
    "do_activity": ActionPolicy(access="open"),
    "end": ActionPolicy(access="open"),
    "open_ai_settings": ActionPolicy(access="signedIn", reason="change AI settings"),
    "sign_out": ActionPolicy(access="signedIn", reason="sign out"),
}

_STRICT = ConfigDict(extra="forbid", strict=True, frozen=True)


class StateCommand(BaseModel):
    """Ask the desktop whether the user is signed in."""

    model_config = _STRICT
    kind: Literal["state"]


class ActionArgs(BaseModel):
    """Arguments an action may take. Unknown fields are refused."""

    model_config = _STRICT
    resume: ActionName | None = None
    # What agents sent before `place` existed; desktops still understand it.
    corner: Corner | None = None
    place: Place | None = None
    direction: Direction | None = None
    x: Percent | None = None
    y: Percent | None = None
    activity: Activity | None = None
    confirmed: bool | None = None
    reason: str | None = Field(default=None, max_length=64)


class ActionCommand(BaseModel):
    """Run one robot action."""

    model_config = _STRICT
    kind: Literal["action"]
    name: ActionName
    args: ActionArgs | None = None


type DesktopCommand = Annotated[StateCommand | ActionCommand, Field(discriminator="kind")]

#: Validates a command (used by the contract test and before sending).
COMMANDS: TypeAdapter[DesktopCommand] = TypeAdapter(DesktopCommand)


class DesktopState(BaseModel):
    """What the desktop reports about the user."""

    model_config = ConfigDict(frozen=True, extra="ignore")
    signedIn: bool  # noqa: N815 - wire name
    userName: str | None = None  # noqa: N815 - wire name


class CommandResult(BaseModel):
    """The desktop's answer. Extra fields are ignored, so a newer desktop can't break the worker."""

    model_config = ConfigDict(frozen=True, extra="ignore")
    ok: bool
    message: str
    status: Literal["done", "sign_in_required", "cancelled"] | None = None
    reason: str | None = None
    state: DesktopState | None = None


class AuthChangedEvent(BaseModel):
    """The user signed in or out on the desktop, mid-conversation."""

    model_config = ConfigDict(frozen=True, extra="ignore", strict=True)
    kind: Literal["auth_changed"]
    signedIn: bool  # noqa: N815 - wire name
    userName: str | None = None  # noqa: N815 - wire name


type DesktopEvent = Annotated[AuthChangedEvent, Field(discriminator="kind")]

RESULTS: TypeAdapter[CommandResult] = TypeAdapter(CommandResult)
EVENTS: TypeAdapter[DesktopEvent] = TypeAdapter(DesktopEvent)


def action(name: ActionName, **args: object) -> ActionCommand:
    """Build a validated action command.

    Args:
        name: The action.
        **args: Its arguments; ``None`` values are dropped.

    Returns:
        The command, validated against the contract.
    """
    given = {key: value for key, value in args.items() if value is not None}
    return ActionCommand(kind="action", name=name, args=ActionArgs(**given) if given else None)
