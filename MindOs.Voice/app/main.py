"""Voice worker entrypoint.

A long-lived process that registers with LiveKit as the "mindos" agent and
joins a room only when MindOs.Service dispatches it — which happens when the
browser joins with a token carrying the dispatch. Scales on active sessions,
not CPU: a worker can idle at 20% CPU with every session slot full.

    python -m app.main dev     development: verbose logs, reloads on change
    python -m app.main start   production
"""

from __future__ import annotations

import asyncio
import logging
import sys
from collections.abc import Coroutine
from typing import Any

from livekit.agents import (
    AgentServer,
    AgentSession,
    AudioConfig,
    BackgroundAudioPlayer,
    BuiltinAudioClip,
    CloseEvent,
    ConversationItemAddedEvent,
    JobContext,
    UserStateChangedEvent,
    cli,
)
from livekit.agents.llm import ChatMessage

from .assistant import MindOSAssistant
from .browser import BrowserBridge
from .config import get_settings
from .metadata import parse_metadata
from .persona import greeting_instructions
from .protocol import describe_screen
from .session import build_room_options, build_session
from .telemetry import SessionReporter

logger = logging.getLogger("mindos.voice")

settings = get_settings()

server = AgentServer(
    # Passed explicitly: configuration comes from the repo-root .env through
    # pydantic-settings, which never populates os.environ.
    ws_url=settings.livekit_url,
    api_key=settings.livekit_api_key,
    api_secret=settings.livekit_api_secret,
    # A deploy must never cut off a live conversation.
    drain_timeout=900,
    prometheus_port=settings.metrics_port,
)


@server.rtc_session(agent_name=settings.agent_name)
async def entrypoint(ctx: JobContext) -> None:
    """One conversation, from the greeting to the goodbye."""
    meta = parse_metadata(ctx.job.metadata)
    logger.info("joining %s for voice session %s", ctx.room.name, meta.voice_session_id)

    await ctx.connect()
    user = await ctx.wait_for_participant(identity=meta.user_identity)

    bridge = BrowserBridge(ctx.room, user.identity, settings.command_timeout_seconds)
    session = build_session(settings, meta)
    assistant = MindOSAssistant(
        bridge=bridge, meta=meta, filler_delay=settings.filler_delay_seconds
    )

    _handle_silence(session, bridge)
    _report_telemetry(ctx, session, meta.voice_session_id)

    await session.start(
        agent=assistant,
        room=ctx.room,
        room_options=build_room_options(settings, user.identity),
    )

    if settings.thinking_sound:
        await _thinking_sound().start(room=ctx.room, agent_session=session)

    # Greet from what the user is actually looking at.
    first_screen = await bridge.send({"kind": "screen"}, timeout=3.0)
    session.generate_reply(
        instructions=greeting_instructions(meta, describe_screen(first_screen.get("screen")))
    )


def _report_telemetry(ctx: JobContext, session: AgentSession[None], voice_session_id: str) -> None:
    """Report each finished reply and the session's end to MindOs.Service."""
    reporter = SessionReporter(
        api_url=settings.service_url,
        token=settings.internal_service_token,
        voice_session_id=voice_session_id,
    )
    if not reporter.enabled:
        logger.info("session telemetry off: set INTERNAL_SERVICE_TOKEN to report to MindOs.Service")
        return

    @session.on("conversation_item_added")
    def _on_item(event: ConversationItemAddedEvent) -> None:
        item = event.item
        if not isinstance(item, ChatMessage) or item.role != "assistant":
            return
        # e2e_latency runs from the end of the user's speech to the reply's
        # first audio. A greeting has no user turn before it, so it has none.
        latency = item.metrics.get("e2e_latency")
        reporter.turn(
            first_audio_ms=round(latency * 1000) if latency is not None else None,
            interrupted=item.interrupted,
        )

    @session.on("close")
    def _on_close(event: CloseEvent) -> None:
        reporter.ended(str(getattr(event.reason, "value", event.reason)))

    # Registered last so it runs after the close report has been queued.
    ctx.add_shutdown_callback(reporter.aclose)


def _handle_silence(session: AgentSession[None], bridge: BrowserBridge) -> None:
    """Check in once when the user goes quiet; end the call if they stay quiet.

    A person on a call says "still there?" before hanging up — they do not
    hang up silently, and they do not keep asking. Speaking again resets it.
    """
    check_ins = 0

    @session.on("user_state_changed")
    def _on_user_state(event: UserStateChangedEvent) -> None:
        nonlocal check_ins

        if event.new_state == "speaking":
            check_ins = 0
            return
        if event.new_state != "away":
            return

        check_ins += 1
        if check_ins == 1:
            session.generate_reply(
                instructions="The user has gone quiet. Check, in a few casual words, whether "
                "they're still there or need anything else."
            )
            return

        async def _goodbye() -> None:
            handle = session.say("I'll let you go. Just call me when you need me.")
            await handle.wait_for_playout()
            await bridge.send({"kind": "end", "reason": "idle"})

        _spawn(_goodbye())


def _thinking_sound() -> BackgroundAudioPlayer:
    """Quiet keyboard sounds while thinking: the cue that silence means working, not broken."""
    return BackgroundAudioPlayer(
        thinking_sound=[
            AudioConfig(BuiltinAudioClip.KEYBOARD_TYPING, volume=0.35),
            AudioConfig(BuiltinAudioClip.KEYBOARD_TYPING2, volume=0.3),
        ],
    )


# Event callbacks are synchronous, so async follow-ups are scheduled as tasks.
# asyncio keeps only weak references to tasks; this set holds them until done
# so a pending goodbye cannot be garbage-collected mid-sentence.
_background: set[asyncio.Task[None]] = set()


def _spawn(coroutine: Coroutine[Any, Any, None]) -> None:
    task = asyncio.create_task(coroutine)
    _background.add(task)
    task.add_done_callback(_background.discard)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

    # Only commands that connect to LiveKit need credentials. download-files
    # fetches model weights and runs at image build time, where no secrets
    # exist; --help likewise needs none.
    connects = any(command in sys.argv[1:] for command in ("start", "dev", "connect", "console"))

    if connects and not settings.configured:
        logger.error(
            "voice worker not configured — set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET"
        )
        sys.exit(1)

    cli.run_app(server)


if __name__ == "__main__":
    main()
