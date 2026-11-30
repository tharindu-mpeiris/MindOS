"""How screens and command results are described to the model.

The description is the model's only view of the app, so its ordering and
markers are behaviour: STATE first, DANGER and USER-MUST-TYPE visible, refs
present, and a hard size cap.
"""

from __future__ import annotations

from app.protocol import (
    MAX_SCREEN_CHARS,
    CommandResult,
    ScreenSnapshot,
    describe_screen,
    tool_answer,
)


def _screen(**overrides: object) -> ScreenSnapshot:
    screen: ScreenSnapshot = {
        "title": "MindOS",
        "path": "/",
        "headings": ["Recon sweep"],
        "messages": [],
        "context": ['Mission "Recon sweep" is running.'],
        "elements": [
            {"ref": "e1", "role": "button", "name": "Advance phase"},
            {"ref": "e2", "role": "button", "name": "Sign out", "danger": True},
            {"ref": "e3", "role": "textbox", "name": "API key", "manualOnly": True},
            {"ref": "e4", "role": "checkbox", "name": "Map routes", "checked": False},
        ],
        "truncated": False,
        "actions": [
            {
                "name": "mission.set_objective",
                "description": "Change one objective.",
                "params": {"objective": "label or number", "status": "done or queued"},
            }
        ],
    }
    screen.update(overrides)  # type: ignore[typeddict-item]
    return screen


def test_state_comes_first_so_meaning_leads_the_description() -> None:
    lines = describe_screen(_screen()).splitlines()

    assert lines[0] == 'STATE: Mission "Recon sweep" is running.'
    assert lines[1] == "PAGE: MindOS (/)"


def test_risky_and_secret_controls_are_marked() -> None:
    text = describe_screen(_screen())

    assert 'e2 button "Sign out" [DANGER]' in text
    assert 'e3 textbox "API key" [USER-MUST-TYPE]' in text
    assert 'e4 checkbox "Map routes" [off]' in text


def test_actions_are_listed_with_their_arguments() -> None:
    text = describe_screen(_screen())

    assert "- mission.set_objective(objective: label or number, status: done or queued)" in text


def test_an_open_dialog_is_called_out() -> None:
    text = describe_screen(_screen(dialog="Confirm abort"))

    assert "OPEN DIALOG: Confirm abort" in text


def test_a_huge_screen_is_capped() -> None:
    many = [{"ref": f"e{i}", "role": "button", "name": "x" * 70} for i in range(400)]

    text = describe_screen(_screen(elements=many))

    assert len(text) <= MAX_SCREEN_CHARS + len("\n(cut)")
    assert text.endswith("(cut)")


def test_no_screen_describes_as_empty() -> None:
    assert describe_screen(None) == ""


def test_a_confirmation_request_tells_the_model_to_ask_first() -> None:
    result: CommandResult = {
        "ok": False,
        "message": "Needs confirmation.",
        "needsConfirmation": "Abort this mission?",
    }

    answer = tool_answer(result)

    assert answer.startswith("FAILED: Needs confirmation.")
    assert 'ask the user "Abort this mission?"' in answer
    assert "confirmed=true" in answer


def test_a_success_carries_the_new_screen_and_data() -> None:
    result: CommandResult = {
        "ok": True,
        "message": "Done.",
        "data": {"count": 2},
        "screen": _screen(),
    }

    answer = tool_answer(result)

    assert answer.startswith("OK: Done.")
    assert 'DATA: {"count": 2}' in answer
    assert "STATE: Mission" in answer
