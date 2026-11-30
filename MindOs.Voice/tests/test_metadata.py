"""Reading the dispatch metadata MindOs.Service writes into the join token."""

from __future__ import annotations

import json

import pytest

from app.metadata import MissingMetadataError, parse_metadata


def test_camel_cased_fields_from_dotnet_are_read() -> None:
    raw = json.dumps(
        {
            "voiceSessionId": "v1",
            "agentSessionId": "a1",
            "userIdentity": "user-123",
            "userName": "Jane",
            "locale": "en-GB",
            "timeZone": "Europe/London",
            "model": "gemini-3.5-flash",
        }
    )

    meta = parse_metadata(raw)

    assert meta.user_identity == "user-123"
    assert meta.user_name == "Jane"
    assert meta.time_zone == "Europe/London"
    assert meta.language == "en"


def test_optional_fields_default_sensibly() -> None:
    meta = parse_metadata(json.dumps({"userIdentity": "user-1"}))

    assert meta.locale == "en-US"
    assert meta.user_name is None
    assert meta.model is None


@pytest.mark.parametrize("raw", [None, "", "not json", json.dumps({"userIdentity": ""})])
def test_a_job_not_started_by_mindos_is_refused_with_guidance(raw: str | None) -> None:
    with pytest.raises(MissingMetadataError, match="Start voice from the MindOS app"):
        parse_metadata(raw)
