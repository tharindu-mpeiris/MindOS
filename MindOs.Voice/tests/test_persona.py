"""The system prompt and the opening line."""

from __future__ import annotations

from datetime import UTC, datetime

from app.metadata import VoiceJobMetadata
from app.persona import build_instructions, greeting_instructions


def _meta(**overrides: object) -> VoiceJobMetadata:
    return VoiceJobMetadata.model_validate({"userIdentity": "user-1", **overrides})


def test_the_greeting_uses_the_users_local_part_of_day() -> None:
    # 20:30 UTC is 21:30 in London during summer time: evening there.
    now = datetime(2026, 7, 1, 20, 30, tzinfo=UTC)

    text = greeting_instructions(_meta(timeZone="Europe/London", userName="Jane"), "PAGE: x", now)

    assert "it's evening for them (21:30)" in text
    assert "Their name is Jane." in text
    assert text.endswith("CURRENT SCREEN:\nPAGE: x")


def test_an_unknown_time_zone_falls_back_to_utc_instead_of_failing() -> None:
    now = datetime(2026, 7, 1, 9, 0, tzinfo=UTC)

    text = greeting_instructions(_meta(timeZone="Mars/Olympus_Mons"), "", now)

    assert "it's morning for them (09:00)" in text


def test_instructions_name_the_user_and_switch_language_when_needed() -> None:
    english = build_instructions(_meta(userName="Jane"))
    french = build_instructions(_meta(locale="fr-FR"))

    assert "You're speaking with Jane." in english
    assert "Speak in the user's language" not in english
    assert "Speak in the user's language (fr-FR)" in french


def test_the_safety_rules_are_always_present() -> None:
    text = build_instructions(_meta())

    assert "DANGER" in text
    assert "USER-MUST-TYPE" in text
    assert "end_conversation" in text
