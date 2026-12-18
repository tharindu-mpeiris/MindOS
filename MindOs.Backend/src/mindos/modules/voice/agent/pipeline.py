"""The audio pipeline: how MindOS hears, when it speaks, which model thinks, how it sounds.

Pipeline mode (STT → LLM → TTS), carried over unchanged from the original worker. What makes
the timing feel human lives here:

* Semantic turn detection: waits through "open the... um... settings" and answers immediately
  when a sentence is clearly finished.
* Adaptive barge-in: the user can cut in at any time, but "mhm" while MindOS talks is agreement,
  not an interruption.
* False-interruption resume: a cough doesn't cost the user the answer.
* Preemptive generation: the reply starts on a stable partial transcript.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, assert_never

from google.genai import types as genai_types
from livekit.agents import (
    NOT_GIVEN,
    AgentSession,
    NotGivenOr,
    TurnHandlingOptions,
    inference,
    llm,
    room_io,
    vad,
)
from livekit.agents.inference import TurnDetector
from livekit.agents.voice.turn import (
    EndpointingOptions,
    InterruptionOptions,
    PreemptiveGenerationOptions,
)
from livekit.plugins import anthropic, google, noise_cancellation, silero

from mindos.modules.ai_settings.contracts import (
    AnthropicBinding,
    GeminiBinding,
    InferenceFallback,
    ModelBinding,
)
from mindos.modules.voice.agent.metadata import VoiceJobMetadata
from mindos.modules.voice.contracts import ResolvedVoice
from mindos.modules.voice.domain import SpeechSpeed

# Words STT should never mishear: the product name and the words of its settings.
_KEYTERMS = ["MindOS", "Gemini", "Claude", "Anthropic", "settings", "sign in"]


@dataclass(frozen=True, slots=True)
class AgentTuning:
    """Every tunable of the conversation, with measured defaults.

    Attributes:
        livekit_url: LiveKit server URL.
        livekit_api_key: LiveKit API key (also bills LiveKit Inference).
        livekit_api_secret: LiveKit API secret.
        stt_model: Streaming STT with word alignment, through LiveKit Inference.
        tts_model: Voice model, through LiveKit Inference.
        tts_voice: Voice id.
        temperature: Low enough to stay on task, high enough to not repeat itself.
        llm_timeout_ms: How long one Gemini call may take before it fails (the Anthropic
            SDK's own default is already long).
        fallback_model: LiveKit Inference model used when the chosen provider fails.
        fallback_first_token_seconds: How long to wait for the chosen model's first token
            before switching to the fallback for that reply.
        guest_max_output_tokens: Cost bound for anonymous conversations.
        max_output_tokens: Reply ceiling for signed-in conversations.
        min_silence_duration: VAD silence floor; 0.25 s is the turn detector's minimum.
        min_endpointing_delay: Shortest wait before answering a finished sentence.
        max_endpointing_delay: Longest wait through a hesitation.
        vad_activation_threshold: Speech probability that counts as speaking.
        interrupt_min_speech_ms: Speech needed before it counts as a barge-in.
        min_interruption_words: Words needed before it counts as a barge-in.
        backchannel_max_ms: Agreement noises shorter than this never interrupt.
        preemptive_generation: Start replying on a stable partial transcript.
        thinking_sound: Soft keyboard sound while thinking.
        filler_delay_seconds: Seconds a step may run before "one sec".
        away_timeout_seconds: Silence before the conversation quietly ends.
        command_timeout_seconds: How long a desktop action may take.
        noise_cancellation: ``auto`` enables it on LiveKit Cloud, where the model is served.
    """

    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str = field(repr=False)
    stt_model: str = "deepgram/nova-3"
    tts_model: str = "cartesia/sonic-3.5"
    tts_voice: str = "a167e0f3-df7e-4d52-a9c3-f949145efdab"
    temperature: float = 0.7
    llm_timeout_ms: int = 12_000
    fallback_model: str = "google/gemini-2.5-flash"
    fallback_first_token_seconds: float = 8.0
    guest_max_output_tokens: int = 400
    max_output_tokens: int = 1024
    min_silence_duration: float = 0.25
    min_endpointing_delay: float = 0.3
    max_endpointing_delay: float = 1.6
    vad_activation_threshold: float = 0.5
    interrupt_min_speech_ms: int = 150
    min_interruption_words: int = 1
    backchannel_max_ms: int = 700
    preemptive_generation: bool = True
    thinking_sound: bool = True
    filler_delay_seconds: float = 1.2
    away_timeout_seconds: float = 30.0
    command_timeout_seconds: float = 30.0
    noise_cancellation: str = "auto"

    @property
    def use_noise_cancellation(self) -> bool:
        """Whether to run background-voice cancellation."""
        if self.noise_cancellation == "auto":
            return ".livekit.cloud" in self.livekit_url
        return self.noise_cancellation == "on"


def language_model(binding: ModelBinding, tuning: AgentTuning, *, guest: bool) -> llm.LLM[Any]:
    """Build the LLM a conversation runs on, from its resolved binding.

    Args:
        binding: Which provider, model and key (resolved in-process by AI settings).
        tuning: Temperature and output caps.
        guest: Guests get a tighter output cap; their conversations run on the service's key.

    Returns:
        The LiveKit LLM. Keys stay in this object only, never in logs or metadata.
    """
    cap = tuning.guest_max_output_tokens if guest else tuning.max_output_tokens
    match binding:
        case GeminiBinding(model=model, api_key=key):
            return google.LLM(
                model=model,
                api_key=key,
                temperature=tuning.temperature,
                max_output_tokens=cap,
                # Thinking off: reasoning adds a second or more before the first word, which
                # reads as hesitation. Measured on gemini-3.1-flash-lite: 2.4-3 s to first token
                # with it off, 2-5.5 s with the default.
                thinking_config=_thinking_off(model),
                # Gemini refuses any deadline under 10 s outright. A slow reply is cut short
                # sooner than this by the fallback's own, shorter patience.
                http_options=genai_types.HttpOptions(timeout=tuning.llm_timeout_ms),
            )
        case AnthropicBinding(model=model, api_key=key):
            return anthropic.LLM(
                model=model,
                api_key=key,
                temperature=tuning.temperature,
                max_tokens=cap,
            )
        case InferenceFallback(model=model):
            return inference.LLM(
                model=model,
                api_key=tuning.livekit_api_key,
                api_secret=tuning.livekit_api_secret,
                extra_kwargs={"temperature": tuning.temperature, "max_completion_tokens": cap},
            )
        case _:
            assert_never(binding)


def with_fallback(primary: llm.LLM[Any], tuning: AgentTuning) -> llm.LLM[Any]:
    """Wrap the chosen model so an outage never silences the robot.

    If the chosen provider errors or is too slow to start a reply (for example a 503 "high
    demand" from Gemini), that reply comes from LiveKit Inference instead. The next reply tries
    the chosen model again.

    Args:
        primary: The user's (or the default) model.
        tuning: Fallback model and patience.

    Returns:
        The wrapped model, or ``primary`` itself when it already is the fallback.
    """
    if isinstance(primary, inference.LLM) and primary.model == tuning.fallback_model:
        return primary
    fallback = inference.LLM(
        model=tuning.fallback_model,
        api_key=tuning.livekit_api_key,
        api_secret=tuning.livekit_api_secret,
    )
    return llm.FallbackAdapter(
        [primary, fallback],
        attempt_timeout=tuning.fallback_first_token_seconds,
        # No second try on a model that just timed out or said "high demand": switch at once.
        max_retry_per_llm=0,
    )


def _thinking_off(model: str) -> genai_types.ThinkingConfig:
    # Gemini 3 replaced the token budget with levels; "minimal" is its "off".
    if model.startswith("gemini-3"):
        return genai_types.ThinkingConfig(thinking_level=genai_types.ThinkingLevel.MINIMAL)
    return genai_types.ThinkingConfig(thinking_budget=0)


def load_vad(tuning: AgentTuning) -> vad.VAD:
    """Load the voice-activity model. Done once per worker process, at warm-up."""
    return silero.VAD.load(
        min_silence_duration=tuning.min_silence_duration,
        activation_threshold=tuning.vad_activation_threshold,
    )


def build_session(
    tuning: AgentTuning,
    meta: VoiceJobMetadata,
    model: llm.LLM[Any],
    voice_activity: vad.VAD,
    *,
    voice: ResolvedVoice | None = None,
) -> AgentSession[None]:
    """Construct the AgentSession for one conversation.

    Args:
        tuning: Server-wide tuning.
        meta: Who the conversation is with.
        model: The language model.
        voice_activity: The process's VAD.
        voice: The owner's voice preferences; ``None`` speaks with the tuning's voice.
    """
    return AgentSession(
        vad=voice_activity,
        stt=inference.STT(
            model=tuning.stt_model,
            # A model id that pins its language (":en") must not be overridden.
            language=meta.language if ":" not in tuning.stt_model else NOT_GIVEN,
            api_key=tuning.livekit_api_key,
            api_secret=tuning.livekit_api_secret,
        ),
        llm=model,
        tts=inference.TTS(
            model=tuning.tts_model,
            voice=voice.voice if voice else tuning.tts_voice,
            language=meta.language,
            api_key=tuning.livekit_api_key,
            api_secret=tuning.livekit_api_secret,
            extra_kwargs=_speed_options(tuning.tts_model, voice),
        ),
        stt_context_options={
            "keyterms": _KEYTERMS,
            "keyterm_detection": {"enabled": True},
            "forward_chat_context": True,
        },
        turn_handling=TurnHandlingOptions(
            turn_detection=TurnDetector(
                # The full model, on LiveKit Inference: knows a finished sentence in about 0.4 s
                # where the small local one took 0.9 s. The local one stays as its backup.
                version="v1",
                api_key=tuning.livekit_api_key,
                api_secret=tuning.livekit_api_secret,
                unlikely_threshold=_given(None),
                backchannel_threshold=_given(None),
            ),
            endpointing=EndpointingOptions(
                mode="dynamic",
                min_delay=tuning.min_endpointing_delay,
                max_delay=tuning.max_endpointing_delay,
            ),
            interruption=InterruptionOptions(
                enabled=True,
                mode="adaptive",
                min_duration=tuning.interrupt_min_speech_ms / 1000,
                min_words=tuning.min_interruption_words,
                backchannel_boundary=tuning.backchannel_max_ms / 1000,
                resume_false_interruption=True,
            ),
            preemptive_generation=PreemptiveGenerationOptions(
                enabled=tuning.preemptive_generation,
                preemptive_tts=tuning.preemptive_generation,
            ),
        ),
        max_tool_steps=4,
        user_away_timeout=tuning.away_timeout_seconds,
    )


def build_room_options(tuning: AgentTuning, participant_identity: str) -> room_io.RoomOptions:
    """How the session listens in the room: to the desktop only, with noise cancellation."""
    return room_io.RoomOptions(
        audio_input=room_io.AudioInputOptions(
            # Plays back what the user said before the agent finished joining.
            pre_connect_audio=True,
            noise_cancellation=noise_cancellation.BVC() if tuning.use_noise_cancellation else None,
        ),
        participant_identity=participant_identity,
        close_on_disconnect=True,
        delete_room_on_close=True,
    )


def _speed_options(tts_model: str, voice: ResolvedVoice | None) -> NotGivenOr[dict[str, Any]]:
    # The speed preset is a Cartesia option; other providers would reject the unknown key,
    # and "normal" is the provider default, so send nothing in either case.
    if voice is None or voice.speed is SpeechSpeed.NORMAL or not tts_model.startswith("cartesia/"):
        return NOT_GIVEN
    return {"speed": voice.speed.value}


def _given(value: float | None) -> NotGivenOr[float]:
    return NOT_GIVEN if value is None else value
