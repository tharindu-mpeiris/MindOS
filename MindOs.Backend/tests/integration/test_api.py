"""End-to-end HTTP behaviour: contracts, error shape, auth, and persistence through the ORM."""

from __future__ import annotations

import httpx

from tests.integration.conftest import GEMINI_KEY


async def test_health(client: httpx.AsyncClient) -> None:
    assert (await client.get("/health")).json() == {"status": "ok"}
    assert (await client.get("/health/ready")).json() == {"status": "ready"}


async def test_protected_route_returns_problem_details(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/auth/me")
    assert response.status_code == 401
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json()["code"] == "auth.required"


async def test_invalid_body_is_a_422_problem(
    client: httpx.AsyncClient, bearer: dict[str, str]
) -> None:
    response = await client.put(
        "/api/ai/settings", json={"provider": "openai", "model": "x"}, headers=bearer
    )
    assert response.status_code == 422
    assert response.json()["code"] == "request.invalid"


async def test_ai_settings_round_trip(client: httpx.AsyncClient, bearer: dict[str, str]) -> None:
    initial = (await client.get("/api/ai/settings", headers=bearer)).json()
    assert initial == {
        "provider": "gemini",
        "model": "gemini-3.1-flash-lite",
        "hasKey": {"gemini": False, "anthropic": False},
        "usesDefault": True,
    }

    models = await client.post(
        "/api/ai/models", json={"provider": "gemini", "apiKey": GEMINI_KEY}, headers=bearer
    )
    assert models.json() == {
        "models": [{"id": "gemini-3.5-flash", "displayName": "Gemini 3.5 Flash"}]
    }

    saved = await client.put(
        "/api/ai/settings",
        json={"provider": "gemini", "model": "gemini-3.5-flash", "apiKey": GEMINI_KEY},
        headers=bearer,
    )
    assert saved.status_code == 204

    after = await client.get("/api/ai/settings", headers=bearer)
    assert after.json()["hasKey"] == {"gemini": True, "anthropic": False}
    assert GEMINI_KEY not in after.text


async def test_voice_preferences_round_trip(
    client: httpx.AsyncClient, bearer: dict[str, str]
) -> None:
    initial = (await client.get("/api/voice/preferences", headers=bearer)).json()
    assert initial["usesDefault"] is True
    assert initial["speed"] == "normal"
    assert initial["thinkingSound"] is True
    assert initial["voices"][0]["id"] == initial["voice"]
    other = initial["voices"][1]["id"]

    body = {"voice": other, "speed": "fast", "thinkingSound": False}
    saved = await client.put("/api/voice/preferences", json=body, headers=bearer)
    assert saved.status_code == 204
    after = (await client.get("/api/voice/preferences", headers=bearer)).json()
    assert (after["voice"], after["speed"], after["thinkingSound"], after["usesDefault"]) == (
        other,
        "fast",
        False,
        False,
    )

    unknown = {"voice": "not-a-voice", "speed": "normal", "thinkingSound": True}
    rejected = await client.put("/api/voice/preferences", json=unknown, headers=bearer)
    assert rejected.status_code == 422
    assert rejected.json()["code"] == "voice.voice_not_offered"


async def test_voice_preferences_require_sign_in(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/voice/preferences")).status_code == 401


async def test_rejected_key_is_reported(client: httpx.AsyncClient, bearer: dict[str, str]) -> None:
    response = await client.post(
        "/api/ai/models", json={"provider": "gemini", "apiKey": "AIza" + "w" * 35}, headers=bearer
    )
    assert response.status_code == 422
    assert response.json()["code"] == "ai.key_invalid"


async def test_guest_session_lifecycle(client: httpx.AsyncClient) -> None:
    device = {"X-Device-Id": "device-abc-123"}
    started = await client.post(
        "/api/voice/guest-sessions", json={"locale": "en-GB"}, headers=device
    )
    assert started.status_code == 201
    body = started.json()
    assert body["roomUrl"] == "wss://lk.test" and body["token"].count(".") == 2

    session = body["sessionId"]
    stranger = await client.post(
        f"/api/voice/sessions/{session}/end", json={}, headers={"X-Device-Id": "someone-else"}
    )
    assert stranger.status_code == 404
    assert (
        await client.post(f"/api/voice/sessions/{session}/active", headers=device)
    ).status_code == 204
    assert (
        await client.post(
            f"/api/voice/sessions/{session}/end", json={"reason": "declined"}, headers=device
        )
    ).status_code == 204


async def test_providers_list_is_empty_without_credentials(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/auth/providers")).json() == {"providers": []}


async def test_guest_conversation_is_claimed_after_sign_in(
    client: httpx.AsyncClient, bearer: dict[str, str]
) -> None:
    device = {"X-Device-Id": "device-abc-123"}
    started = await client.post("/api/voice/guest-sessions", json={}, headers=device)
    session = started.json()["sessionId"]
    claim = f"/api/voice/sessions/{session}/claim"

    assert (await client.post(claim, headers=device)).status_code == 401
    stolen = await client.post(claim, headers={**bearer, "X-Device-Id": "someone-else"})
    assert stolen.status_code == 404
    assert (await client.post(claim, headers={**bearer, **device})).status_code == 204
    # Now the bearer owns it; the device id alone no longer does.
    assert (
        await client.post(f"/api/voice/sessions/{session}/end", json={}, headers=device)
    ).status_code == 404
    assert (
        await client.post(f"/api/voice/sessions/{session}/end", json={}, headers=bearer)
    ).status_code == 204
