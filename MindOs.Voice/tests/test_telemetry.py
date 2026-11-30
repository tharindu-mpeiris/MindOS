"""Session telemetry reaches the service's internal endpoints, and never hurts the call."""

from __future__ import annotations

from typing import Any

from aiohttp import web
from aiohttp.test_utils import TestServer

from app.telemetry import SessionReporter


async def _capturing_server(received: list[tuple[str, str, dict[str, Any]]]) -> TestServer:
    async def handler(request: web.Request) -> web.Response:
        received.append(
            (request.path, request.headers.get("X-Internal-Token", ""), await request.json())
        )
        return web.Response(status=204)

    app = web.Application()
    app.router.add_post("/api/internal/voice/sessions/{id}/{what}", handler)
    server = TestServer(app)
    await server.start_server()
    return server


async def test_turns_and_the_end_are_posted_with_the_internal_token() -> None:
    received: list[tuple[str, str, dict[str, Any]]] = []
    server = await _capturing_server(received)
    try:
        reporter = SessionReporter(
            api_url=str(server.make_url("/")), token="secret-token", voice_session_id="s1"
        )

        reporter.turn(first_audio_ms=640, interrupted=False)
        reporter.turn(first_audio_ms=None, interrupted=True)
        reporter.ended("participant_disconnected")
        await reporter.aclose()
    finally:
        await server.close()

    # Reports go out concurrently, so arrival order is not part of the contract.
    assert sorted(received, key=repr) == sorted(
        [
            (
                "/api/internal/voice/sessions/s1/turns",
                "secret-token",
                {"firstAudioMs": 640, "interrupted": False},
            ),
            (
                "/api/internal/voice/sessions/s1/turns",
                "secret-token",
                {"firstAudioMs": None, "interrupted": True},
            ),
            (
                "/api/internal/voice/sessions/s1/end",
                "secret-token",
                {"reason": "participant_disconnected"},
            ),
        ],
        key=repr,
    )


async def test_without_a_token_nothing_is_sent() -> None:
    reporter = SessionReporter(api_url="http://localhost:1", token="", voice_session_id="s1")

    reporter.turn(first_audio_ms=500, interrupted=False)
    await reporter.aclose()

    assert not reporter.enabled


async def test_an_unreachable_service_never_raises_into_the_conversation() -> None:
    # Port 1 refuses connections; the report must fail quietly.
    reporter = SessionReporter(api_url="http://127.0.0.1:1", token="t", voice_session_id="s1")

    reporter.ended("goodbye")
    await reporter.aclose()
