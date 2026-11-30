"""Reports how the conversation went to MindOs.Service.

Per-reply latency and interruptions, and how the session ended. The worker is
the one party that measures these: it hears the user stop and the first audio
go out, it knows when the user talked over a reply, and it sees the room close
even when the browser vanished without a word.

Strictly best-effort. A report that fails is logged and dropped — losing a
statistic must never delay or break a live conversation.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

import aiohttp

logger = logging.getLogger("mindos.voice.telemetry")

#: Longest a single report may take; well under any turn's natural pause.
REPORT_TIMEOUT_SECONDS = 5.0

#: How long shutdown waits for reports still in flight.
DRAIN_TIMEOUT_SECONDS = 3.0


class SessionReporter:
    """Posts reports for one voice session to the service's internal endpoints."""

    def __init__(self, *, api_url: str, token: str, voice_session_id: str) -> None:
        self._base = f"{api_url.rstrip('/')}/api/internal/voice/sessions/{voice_session_id}"
        self._token = token
        # Off unless every piece is present: a worker started without the
        # service (local media debugging) simply reports nothing.
        self._enabled = bool(api_url and token and voice_session_id)
        self._http: aiohttp.ClientSession | None = None
        self._pending: set[asyncio.Task[None]] = set()

    @property
    def enabled(self) -> bool:
        return self._enabled

    def turn(self, *, first_audio_ms: int | None, interrupted: bool) -> None:
        """Report one finished agent reply. Returns immediately."""
        self._post("turns", {"firstAudioMs": first_audio_ms, "interrupted": interrupted})

    def ended(self, reason: str) -> None:
        """Report that the session closed. Returns immediately."""
        self._post("end", {"reason": reason[:128] or "closed"})

    async def aclose(self) -> None:
        """Let reports in flight finish (briefly), then release the connection."""
        if self._pending:
            await asyncio.wait(self._pending, timeout=DRAIN_TIMEOUT_SECONDS)
        if self._http is not None:
            await self._http.close()

    def _post(self, path: str, body: dict[str, Any]) -> None:
        if not self._enabled:
            return
        # Fire and forget, but keep a reference: asyncio holds tasks weakly,
        # and aclose() drains whatever is still pending at shutdown.
        task = asyncio.create_task(self._send(path, body))
        self._pending.add(task)
        task.add_done_callback(self._pending.discard)

    async def _send(self, path: str, body: dict[str, Any]) -> None:
        if self._http is None:
            self._http = aiohttp.ClientSession(
                headers={"X-Internal-Token": self._token},
                timeout=aiohttp.ClientTimeout(total=REPORT_TIMEOUT_SECONDS),
            )
        try:
            async with self._http.post(f"{self._base}/{path}", json=body) as response:
                if response.status >= 400:
                    logger.warning("report %s rejected with %s", path, response.status)
        except (aiohttp.ClientError, TimeoutError) as exc:
            logger.warning("report %s failed: %s", path, exc)
