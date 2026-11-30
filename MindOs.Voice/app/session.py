"""The audio pipeline: how MindOS hears, decides when to speak, and sounds.

Pipeline mode (STT → LLM → TTS) rather than speech-to-speech. MindOS operates
an app through tools and needs exact transcripts; a speech-to-speech model's
self-reported transcript is not authoritative enough for that.

What makes the timing feel human lives here:

  * Semantic turn detection — waits through "add a mission called… um…" and
    answers immediately when a sentence is clearly finished.
  * Adaptive barge-in — the user can cut in at any time, but "mhm" or "yeah"
    while MindOS talks is agreement, not an interruption.
  * False-interruption resume — a cough does not cost the user the answer.
  * Preemptive generation — the reply starts on a stable partial transcript.
"""

from __future__ import annotations

from typing import Any

from livekit.agents import (
    NOT_GIVEN,
    AgentSession,
    NotGivenOr,
    TurnHandlingOptions,
    inference,
    llm,
    room_io,
)
from livekit.agents.inference import TurnDetector
from livekit.agents.voice.turn import (
    EndpointingOptions,
    InterruptionOptions,
    PreemptiveGenerationOptions,
)
from livekit.plugins import google, noise_cancellation, silero

from .config import Settings
from .metadata import VoiceJobMetadata

# Words STT should never mishear: the product name and the app's own vocabulary.
_KEYTERMS = ["MindOS", "mission", "objective", "phase", "recon", "directive"]


def build_session(settings: Settings, meta: VoiceJobMetadata) -> AgentSession[None]:
    """Construct the AgentSession for one conversation."""
    return AgentSession(
        # In-process: no network hop on the speech-detection path.
        vad=silero.VAD.load(
            min_silence_duration=settings.min_silence_duration,
            activation_threshold=settings.vad_activation_threshold,
        ),
        stt=inference.STT(
            model=settings.stt_model,
            # A model id that pins its language (":en") must not be overridden.
            language=meta.language if ":" not in settings.stt_model else NOT_GIVEN,
            api_key=settings.livekit_api_key,
            api_secret=settings.livekit_api_secret,
        ),
        llm=_language_model(settings, meta),
        tts=inference.TTS(
            model=settings.tts_model,
            voice=settings.tts_voice,
            language=meta.language,
            api_key=settings.livekit_api_key,
            api_secret=settings.livekit_api_secret,
        ),
        # Biases recognition towards the app's vocabulary, and learns names
        # from the conversation as it goes — an objective the user just
        # mentioned is recognised correctly the next time they say it.
        stt_context_options={
            "keyterms": _KEYTERMS,
            "keyterm_detection": {"enabled": True},
            "forward_chat_context": True,
        },
        turn_handling=TurnHandlingOptions(
            # Thresholds left to the server's calibrated per-language defaults
            # unless an operator has a measured reason to override them.
            turn_detection=TurnDetector(
                unlikely_threshold=_given(settings.turn_unlikely_threshold),
                backchannel_threshold=_given(settings.turn_backchannel_threshold),
            ),
            endpointing=EndpointingOptions(
                mode="dynamic",
                min_delay=settings.min_endpointing_delay,
                max_delay=settings.max_endpointing_delay,
            ),
            interruption=InterruptionOptions(
                enabled=True,
                mode="adaptive",
                min_duration=settings.interrupt_min_speech_ms / 1000,
                min_words=settings.min_interruption_words,
                backchannel_boundary=settings.backchannel_max_ms / 1000,
                resume_false_interruption=True,
            ),
            preemptive_generation=PreemptiveGenerationOptions(
                enabled=settings.preemptive_generation,
                preemptive_tts=settings.preemptive_generation,
            ),
        ),
        # Operating the UI can take several steps in one turn (type, type, click).
        max_tool_steps=8,
        # Drives the "still there?" check-in; see main.py.
        user_away_timeout=settings.away_timeout_seconds,
    )


def build_room_options(settings: Settings, participant_identity: str) -> room_io.RoomOptions:
    """How the session listens in the room."""
    return room_io.RoomOptions(
        audio_input=room_io.AudioInputOptions(
            # Plays back what the user said before the agent finished joining
            # (the browser buffers it), so their first words are never lost.
            pre_connect_audio=True,
            # Removes background voices and noise before VAD and STT hear the
            # audio — what stops a TV or a colleague from triggering a reply.
            noise_cancellation=noise_cancellation.BVC()
            if settings.use_noise_cancellation
            else None,
        ),
        # Listen to this user only, never another participant who joins.
        participant_identity=participant_identity,
        close_on_disconnect=True,
        delete_room_on_close=True,
    )


def _language_model(settings: Settings, meta: VoiceJobMetadata) -> llm.LLM[Any]:
    model = meta.model or settings.llm_model

    if settings.gemini_api_key:
        # Thinking off: reasoning tokens add a second or more before the first
        # word, which in conversation reads as hesitation.
        return google.LLM(
            model=model,
            api_key=settings.gemini_api_key,
            temperature=settings.llm_temperature,
            thinking_config={"thinking_budget": 0},
        )

    # No key of our own: route the same model through LiveKit Inference.
    return inference.LLM(
        model=model if "/" in model else f"google/{model}",
        api_key=settings.livekit_api_key,
        api_secret=settings.livekit_api_secret,
    )


def _given(value: float | None) -> NotGivenOr[float]:
    return NOT_GIVEN if value is None else value
