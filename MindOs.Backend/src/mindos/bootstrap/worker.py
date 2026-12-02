"""The voice worker entry point: ``python -m mindos.bootstrap.worker start``.

A long-lived process that registers with LiveKit as the ``mindos`` agent and joins a room only
when a session's join token dispatches it. It's the same codebase as the API: it builds the same
container and runs every use case (model resolution, turn telemetry, session end) through the
same mediator, in-process. There's no internal HTTP API between the worker and the API.

    python -m mindos.bootstrap.worker dev             development: verbose, reloads on change
    python -m mindos.bootstrap.worker start           production
    python -m mindos.bootstrap.worker download-files  fetch model weights (image build time)
"""

from __future__ import annotations

import asyncio
import logging
import sys
from collections.abc import Coroutine
from functools import cache
from typing import Any
from uuid import UUID

from livekit.agents import (
    AgentServer,
    AgentSession,
    AudioConfig,
    BackgroundAudioPlayer,
    BuiltinAudioClip,
    CloseEvent,
    ConversationItemAddedEvent,
    JobContext,
    JobProcess,
    UserStateChangedEvent,
    cli,
)
from livekit.agents.llm import ChatMessage

from mindos.bootstrap.container import Container, build_container
from mindos.bootstrap.settings import AppSettings
from mindos.modules.ai_settings.contracts import InferenceFallback, ResolveModelBinding
from mindos.modules.voice.agent.assistant import MindOSAssistant
from mindos.modules.voice.agent.desktop import DesktopBridge
from mindos.modules.voice.agent.metadata import parse_metadata
from mindos.modules.voice.agent.persona import greeting_instructions, signed_in_instructions
from mindos.modules.voice.agent.pipeline import (
    AgentTuning,
    build_room_options,
    build_session,
    language_model,
    load_vad,
    with_fallback,
)
from mindos.modules.voice.agent.protocol import AuthChangedEvent, action
from mindos.modules.voice.contracts import (
    EndVoiceSession,
    GetSessionOwner,
    RecordVoiceTurn,
    ResolveVoicePreferences,
)

_log = logging.getLogger("mindos.voice")


@cache
def settings() -> AppSettings:
    """Configuration, read on first use (never at import, so ``download-files`` needs none)."""
    return AppSettings.model_validate({})


@cache
def tuning() -> AgentTuning:
    """Conversation tuning, from configuration."""
    s = settings()
    return AgentTuning(
        livekit_url=s.livekit_url,
        livekit_api_key=s.livekit_api_key,
        livekit_api_secret=s.livekit_api_secret.get_secret_value(),
        stt_model=s.voice_stt_model,
        tts_model=s.voice_tts_model,
        tts_voice=s.voice_tts_voice,
        noise_cancellation=s.voice_noise_cancellation,
        fallback_model=s.inference_fallback_model,
    )


def build_server() -> AgentServer:
    """Create the LiveKit agent server and register the conversation entry point."""
    s = settings()
    server = AgentServer(
        ws_url=s.livekit_url,
        api_key=s.livekit_api_key,
        api_secret=s.livekit_api_secret.get_secret_value(),
        # A deploy must never cut off a live conversation.
        drain_timeout=900,
        prometheus_port=s.voice_metrics_port,
        # Warm-up imports the speech stack and loads the VAD model, which takes longer than
        # LiveKit's 10 s default on a cold machine; a timed-out warm-up means a missed call.
        initialize_process_timeout=30,
        # Two warm processes answer the first calls instantly; LiveKit's production default of
        # 12 (about 200 MB each) is sized for a busy server, not one desktop user.
        num_idle_processes=2,
        setup_fnc=prewarm,
    )
    server.rtc_session(agent_name=s.voice_agent_name)(entrypoint)
    return server


def prewarm(proc: JobProcess) -> None:
    """Load what every conversation needs once per process, before any call arrives."""
    # Imported here so the first conversation doesn't pay for them on the audio loop.
    import httpcore  # noqa: F401
    import openai.resources.chat  # noqa: F401

    proc.userdata["vad"] = load_vad(tuning())


async def entrypoint(ctx: JobContext) -> None:
    """One conversation, from the greeting to the goodbye.

    Each conversation gets its own small container. LiveKit runs jobs on separate threads with
    separate event loops, and an async database pool must never be shared between loops.
    """
    meta = parse_metadata(ctx.job.metadata)
    services = build_container(settings().model_copy(update={"database_pool_size": 2}))
    agent_tuning = tuning()
    _log.info("joining room", extra={"room": ctx.room.name, "session": meta.voice_session_id})

    # The owner (and so the model and key) comes from the database, never from the token.
    owner = await services.mediator.send(GetSessionOwner(session_id=UUID(meta.voice_session_id)))
    user_id = owner.value.user_id if owner.is_ok else None
    binding = await services.mediator.send(ResolveModelBinding(user_id=user_id))
    if isinstance(binding.value, InferenceFallback):
        _log.warning(
            "no usable model key; using LiveKit Inference", extra={"reason": binding.value.reason}
        )
    # Never fails: a guest, or a user who hasn't chosen, gets the configured defaults.
    voice = (await services.mediator.send(ResolveVoicePreferences(user_id=user_id))).value

    await ctx.connect()
    desktop_participant = await ctx.wait_for_participant(identity=meta.user_identity)
    desktop = DesktopBridge(
        ctx.room, desktop_participant.identity, agent_tuning.command_timeout_seconds
    )
    session = build_session(
        agent_tuning,
        meta,
        with_fallback(
            language_model(binding.value, agent_tuning, guest=user_id is None), agent_tuning
        ),
        ctx.proc.userdata.get("vad") or load_vad(agent_tuning),
        voice=voice,
    )
    assistant = MindOSAssistant(
        desktop=desktop, meta=meta, filler_delay=agent_tuning.filler_delay_seconds
    )

    _follow_sign_in(desktop, session, assistant)
    _handle_silence(session, desktop)
    _report(ctx, session, services, meta.voice_session_id)

    await session.start(
        agent=assistant,
        room=ctx.room,
        room_options=build_room_options(agent_tuning, desktop_participant.identity),
    )
    if agent_tuning.thinking_sound and voice.thinking_sound:
        await _thinking_sound().start(room=ctx.room, agent_session=session)
    session.generate_reply(instructions=greeting_instructions(meta))


def _follow_sign_in(
    desktop: DesktopBridge, session: AgentSession[None], assistant: MindOSAssistant
) -> None:
    """Switch the conversation to signed-in when the user signs in mid-conversation.

    The desktop claims the session and resumes the pending action itself; the agent only
    acknowledges it, so the user never has to repeat the request.
    """

    def on_auth(event: AuthChangedEvent) -> None:
        was_signed_in = assistant.signed_in
        assistant.signed_in = event.signedIn
        if event.signedIn and not was_signed_in:
            session.generate_reply(instructions=signed_in_instructions(event.userName))

    desktop.on_auth_changed(on_auth)


def _report(
    ctx: JobContext, session: AgentSession[None], services: Container, voice_session_id: str
) -> None:
    """Record each reply's latency and the session's end, through the mediator."""
    session_id = UUID(voice_session_id)

    @session.on("conversation_item_added")
    def _on_item(event: ConversationItemAddedEvent) -> None:
        item = event.item
        if not isinstance(item, ChatMessage) or item.role != "assistant":
            return
        # e2e_latency runs from the end of the user's speech to the reply's first audio.
        latency = item.metrics.get("e2e_latency")
        _spawn(
            _send(
                services,
                RecordVoiceTurn(
                    session_id=session_id,
                    first_audio_ms=round(latency * 1000) if latency is not None else None,
                    interrupted=item.interrupted,
                ),
            )
        )

    async def _on_shutdown() -> None:
        await _send(
            services, EndVoiceSession(session_id=session_id, from_worker=True, reason="closed")
        )
        await services.aclose()

    @session.on("close")
    def _on_close(event: CloseEvent) -> None:
        reason = str(getattr(event.reason, "value", event.reason))[:64]
        _spawn(
            _send(
                services,
                EndVoiceSession(session_id=session_id, from_worker=True, reason=_slug(reason)),
            )
        )

    ctx.add_shutdown_callback(_on_shutdown)


def _handle_silence(session: AgentSession[None], desktop: DesktopBridge) -> None:
    """Check in once when the user goes quiet; end the call if they stay quiet.

    A person on a call says "still there?" before hanging up. They don't hang up silently,
    and they don't keep asking. Speaking again resets it.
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

        async def goodbye() -> None:
            handle = session.say("I'll let you go. Just click me when you need me.")
            await handle.wait_for_playout()
            await desktop.send(action("end", reason="idle"))

        _spawn(goodbye())


def _thinking_sound() -> BackgroundAudioPlayer:
    """Quiet keyboard sounds while thinking: silence means working, not broken."""
    return BackgroundAudioPlayer(
        thinking_sound=[
            AudioConfig(BuiltinAudioClip.KEYBOARD_TYPING, volume=0.35),
            AudioConfig(BuiltinAudioClip.KEYBOARD_TYPING2, volume=0.3),
        ],
    )


async def _send(services: Container, message: RecordVoiceTurn | EndVoiceSession) -> None:
    """Send a telemetry message; a failure is logged, never raised into the conversation."""
    try:
        result = await services.mediator.send(message)
        if not result.is_ok:
            _log.info("telemetry not recorded", extra={"code": result.error.code})
    except Exception:
        _log.exception("telemetry failed")


def _slug(text: str) -> str:
    cleaned = "".join(ch if ch.isalnum() else "_" for ch in text.lower()).strip("_")
    return cleaned or "closed"


# Event callbacks are synchronous, so async follow-ups are scheduled as tasks. asyncio keeps
# only weak references to tasks; this set holds them until they finish.
_background: set[asyncio.Task[None]] = set()


def _spawn(coroutine: Coroutine[Any, Any, None]) -> None:
    task = asyncio.create_task(coroutine)
    _background.add(task)
    task.add_done_callback(_background.discard)


def main() -> None:
    """Run the worker CLI."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    if "download-files" in sys.argv[1:]:
        # Image build time: fetch the VAD and turn-detector weights. No secrets exist there.
        cli.run_app(AgentServer())
        return
    if not settings().voice_configured:
        _log.error(
            "voice worker not configured: set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET"
        )
        sys.exit(1)
    cli.run_app(build_server())


if __name__ == "__main__":
    main()
