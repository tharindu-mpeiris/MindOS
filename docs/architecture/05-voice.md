# 05 — Real-Time Voice Architecture

## What has to change

The current pipeline is browser-only and fundamentally not interruptible:

```
mic → webkitSpeechRecognition → wait for isFinal → Socket.IO
    → full agent loop → complete text → window.speechSynthesis
```

Its limits are structural, not tuning problems:

- **Chrome/Edge only.** No Safari, no Firefox, no mobile web.
- **No server-side audio.** The server never sees a waveform, so there is no
  recording, no diarization, no vendor choice, no quality control.
- **Turn-final only.** No partials reach the server, so no speculative prefetch.
- **No barge-in.** `speechSynthesis` runs to completion; the mic is not even
  listening while it speaks.
- **Serialized.** TTS starts only after the full response is generated, adding
  the entire generation time to first-audio latency.

## Target pipeline

```mermaid
graph LR
    MIC["Microphone"] -->|"Opus 48kHz"| RTC["WebRTC"]
    RTC --> SFU["LiveKit SFU"]
    SFU -->|"subscribed track"| W["apps/voice worker"]

    subgraph W2["Voice worker"]
        VAD["Silero VAD"] --> TD["Turn detector"]
        VAD --> STT["Streaming STT"]
        STT --> TD
    end

    W --> W2
    TD -->|"final transcript"| API["apps/api<br/>agent runtime"]
    STT -.->|"stable partials"| API

    API -->|"SSE token stream"| SEG["Sentence segmenter"]
    SEG --> TTS["Streaming TTS"]
    TTS -->|"PCM chunks"| PUB["Publish track"]
    PUB --> SFU
    SFU --> SPK["Speaker"]

    VAD -.->|"barge-in"| INT["Interrupt"]
    INT -.-> TTS
    INT -.-> API
```

## Latency budget

The design target is **p95 first-audio under 1.2s**, p50 under 800ms. Below
~800ms the interaction feels conversational; above ~1.5s users start talking
over the agent because they assume it did not hear them.

| Stage | p50 | p95 | Notes |
|---|---:|---:|---|
| Mic → SFU ingress | 20ms | 40ms | WebRTC, region-dependent |
| SFU → worker | 5ms | 15ms | Same cluster |
| VAD detection | 30ms | 50ms | Silero, 32ms frames |
| **Turn endpointing** | **180ms** | **400ms** | **Dominant, tunable** |
| STT final (post-endpoint) | 80ms | 180ms | Streaming; partials already delivered |
| Context build | 20ms | 120ms | ~0 on prefetch hit |
| LLM TTFT | 300ms | 600ms | Model + prompt size |
| Sentence segmentation | 5ms | 10ms | First clause only |
| TTS TTFB | 90ms | 220ms | Streaming vendor |
| Worker → SFU → speaker | 30ms | 60ms | |
| **Total to first audio** | **~760ms** | **~1.7s** | |

p95 exceeds the target, and the two levers are turn endpointing and LLM TTFT.

### Turn endpointing — the biggest lever

Naive silence-threshold VAD forces a bad trade: a short threshold (200ms) cuts
people off mid-thought; a long one (800ms) makes the agent feel sluggish. Both
are bad, and no single value fixes it because the right answer depends on
whether the utterance is semantically complete.

Use a **semantic turn detector** — a small model over the interim transcript
that predicts whether the utterance is finished — combined with VAD:

```python
# apps/voice/app/agent.py — livekit-agents 1.6.x
AgentSession(
    vad=silero.VAD.load(min_silence_duration=0.25),
    stt=inference.STT(model="assemblyai/universal-streaming:en"),
    turn_handling=TurnHandlingOptions(
        turn_detection=TurnDetector(...),          # semantic endpointing
        endpointing=EndpointingOptions(mode="dynamic", min_delay=0.25, max_delay=2.0),
        interruption=InterruptionOptions(mode="adaptive", backchannel_boundary=0.7),
    ),
)
```

**Two constraints found by running against a live LiveKit project, not by
reading docs:**

1. **`min_silence_duration` has a hard floor of 0.25s** with dynamic
   endpointing. The 0.20s originally specified here fails at startup:
   *"vad min_silence_duration=0.2s is too low for the TurnDetector"*.

2. **Adaptive interruption requires a streaming STT with word-level
   alignment.** Provider STT plugins generally report
   `streaming=False, aligned_transcript=False`, and the framework then
   *silently disables* interruption detection with only a log warning. STT
   therefore runs through LiveKit's inference gateway
   (`streaming=True aligned=word`), which also supplies the interim transcripts
   the UI and speculative prefetch depend on.

The second is the more dangerous: without reading the log you would ship
believing barge-in worked.

Effect: "Book a meeting with…" holds (clearly incomplete) while "Book a meeting
with Sarah tomorrow" fires immediately. This converts a fixed 500ms penalty into
roughly 200ms on complete utterances, and it is the single highest-value latency
change available.

### LLM time-to-first-token

- **Smaller voice context.** ~6k tokens vs ~16k for text ([04](04-agent-runtime.md#token-budgeting)).
- **Prompt caching.** The system prompt and tool schemas are stable across a
  session — cache them so only the turn delta is uncached.
- **Fewer tool schemas.** Filter to the agent's allowlist; 40 tool definitions
  measurably slow the first token and degrade selection.
- **Stream from the first token**, never buffer the response.

### Perceived-latency techniques

Real latency has a floor; perceived latency does not.

| Technique | Effect |
|---|---|
| **Sentence-chunked TTS** | Synthesize on the first clause boundary. Removes full generation time from first-audio. |
| **Filler on slow tools** | If a tool exceeds 600ms, speak "Let me check that…". Turns dead air into responsiveness. |
| **Immediate acknowledgment** | Sub-100ms non-verbal cue (orb state change) so the user knows they were heard. |
| **Preemptive generation** | On high-confidence stable partials, begin generation early; discard if the final transcript diverges. Costs tokens, buys ~200ms. |

Sentence chunking is the one to build first — it is simple and it removes the
largest single block from the critical path.

## Voice worker

New service, `apps/voice`, Python, `livekit-agents`.

```
apps/voice/
├── pyproject.toml
├── Dockerfile
├── app/
│   ├── worker.py            # entrypoint, LiveKit worker registration
│   ├── agent.py             # AgentSession wiring: VAD, STT, LLM shim, TTS
│   ├── llm_bridge.py        # forwards turns to apps/api, streams tokens back
│   ├── interrupt.py         # barge-in handling + spoken-duration tracking
│   ├── providers/
│   │   ├── stt.py           # primary + fallback
│   │   └── tts.py           # primary + fallback
│   └── config.py
└── tests/
```

The critical design point: **the worker contains no business logic.** It does
not know what a note is, cannot query Postgres, and does not execute tools. It
converts audio to text, asks `apps/api` what to say, and converts the answer
back to audio. Everything semantic stays in NestJS, which is what keeps the
domain model in one place.

```python
# app/llm_bridge.py — the seam between media and domain
class MindOSLLM(llm.LLM):
    """Presents apps/api's agent runtime as a LiveKit LLM node."""

    def chat(self, *, chat_ctx: llm.ChatContext, **_) -> llm.LLMStream:
        return _ApiStream(
            session_id=self.session_id,
            transcript=chat_ctx.messages[-1].content,
            api=self.api,
        )


class _ApiStream(llm.LLMStream):
    async def _main_task(self) -> None:
        # SSE from POST /internal/turns — tokens arrive as the model produces them
        async for event in self.api.stream_turn(self.session_id, self.transcript):
            if event.type == "token":
                self._event_ch.send_nowait(_delta(event.text))
            elif event.type == "tool_started":
                await self.on_tool_started(event)     # may trigger a filler phrase
            elif event.type == "error":
                self._event_ch.send_nowait(_delta(FALLBACK_LINE))
```

Tool execution surfaces to the worker only as progress events, so it can decide
whether to speak a filler. It never sees tool arguments or results.

## Barge-in

The defining feature of a natural voice agent, and entirely absent today.

```mermaid
sequenceDiagram
    participant U as User
    participant V as Voice worker
    participant API as apps/api
    participant TTS as TTS

    Note over V: state = SPEAKING
    U->>V: speech detected (VAD)
    V->>V: confirm sustained >120ms (not a cough)

    par Immediate — target <100ms
        V->>TTS: cancel synthesis
        V->>V: flush egress buffer
        V->>V: measure spokenMs
    end

    V->>API: POST /internal/turns/:id/interrupt { spokenMs }
    API->>API: abort LLM stream
    API->>API: truncate assistant msg to spoken offset
    API->>API: persist turn status=INTERRUPTED
    API-->>V: 204

    V->>V: state = LISTENING
    Note over V: user's speech is already being transcribed
```

### Avoiding false triggers

Raw VAD fires on coughs, keyboard noise, and the agent's own voice. Three
mitigations:

1. **Sustained-speech requirement** — ignore VAD activations under ~120ms.
2. **Echo cancellation** — enabled client-side; without it the agent
   interrupts itself, which looks like a haunting.
3. **Backchannel filtering** — "mhm", "yeah", "right" while the agent is
   speaking are acknowledgments, not interruptions. Check the interim transcript
   against a backchannel list before committing to the interrupt. This is worth
   the effort; without it the agent stops every time the user makes an agreeing
   noise.

```python
BACKCHANNELS = {"mhm", "mm", "uh huh", "yeah", "yep", "right", "okay", "ok", "sure", "i see"}

def should_interrupt(interim: str, duration_ms: int) -> bool:
    if duration_ms < 120:
        return False
    cleaned = interim.lower().strip(" .,!?")
    if cleaned in BACKCHANNELS and duration_ms < 700:
        return False
    return True
```

### Spoken-duration measurement

`spokenMs` must reflect audio the user actually heard, including what was
already in the jitter buffer when synthesis stopped. Track playback position
from the publishing track, not from synthesis progress — they can differ by
several hundred milliseconds, and that difference is exactly the text the model
would otherwise wrongly believe was delivered.

## Session management

```mermaid
stateDiagram-v2
    [*] --> PROVISIONING: POST /voice/sessions
    PROVISIONING --> CONNECTING: room created, token issued
    CONNECTING --> ACTIVE: participant + agent joined
    ACTIVE --> ACTIVE: turns
    ACTIVE --> RECONNECTING: transport drop
    RECONNECTING --> ACTIVE: recovered <30s
    RECONNECTING --> ENDED: timeout
    ACTIVE --> ENDED: user ends / idle timeout
    PROVISIONING --> FAILED: provisioning error
    ENDED --> [*]
    FAILED --> [*]
```

| Concern | Decision |
|---|---|
| Room naming | `mindos-{voiceSessionId}` — one room per session, never reused |
| Token TTL | 15 min, refreshed by the client while active |
| Agent dispatch | Explicit — the API requests a worker, so orphaned rooms cost nothing |
| Idle timeout | 120s of no speech → agent says goodbye, then ends |
| Max duration | 60 min hard cap, warning at 55 |
| Reconnect | LiveKit handles ICE restart; session state is in Redis, so a reconnect resumes mid-conversation |
| Cleanup | Room close → `voice.session.ended` → worker enqueues summarization + memory extraction |

### State placement

Session state lives in Redis, keyed by `voiceSessionId`, never in worker memory.
A worker crash mid-session must be recoverable — a replacement worker joins the
same room and resumes with full context.

```
session:{id}:state      → hash  { state, agentId, turnCount, startedAt, locale }
session:{id}:turns      → list  working memory buffer
session:{id}:summary    → string rolling short-term summary
session:{id}:active_turn → string current turnId (for interrupt targeting)
```

TTL of 1 hour past last activity, refreshed on every turn.

## Provider strategy

Abstract behind ports so vendors are swappable and failure is survivable.

| Component | Primary | Fallback | Selection criteria |
|---|---|---|---|
| STT | Streaming, word-level timestamps, interim results | Second vendor | Interim latency and accuracy on domain vocabulary |
| TTS | Streaming, <200ms TTFB, timing marks | Second vendor | TTFB and prosody; timing marks matter for interrupt accuracy |
| VAD | Silero (local) | — | Runs in-process, no network hop |
| Turn detection | Multilingual semantic model | Fixed 500ms silence | Falls back cleanly |

Fallback is automatic on stream error or a TTFB breach, with the switch recorded
on the turn so degraded quality is visible in analytics rather than mysterious.

### Speech-to-speech as an alternative path

A realtime speech-to-speech model (audio in, audio out, no STT/TTS hop) reaches
roughly 300–500ms first-audio — meaningfully better than the pipeline.

The trade-offs are real, though:

| | Pipeline (STT→LLM→TTS) | Speech-to-speech |
|---|---|---|
| Latency | 760ms p50 | 300–500ms |
| Transcript fidelity | Exact, from STT | Model-reported, less reliable |
| Tool calling | Mature | Workable, less predictable |
| Vendor choice | Per-component | Single vendor |
| Cost | Lower | Higher |
| Grounding/citations | Straightforward | Harder — transcript is not authoritative |

**Recommendation:** pipeline mode as the default, because MindOS is tool- and
retrieval-heavy and needs exact transcripts for memory extraction and citations.
Expose the choice as a strategy on the agent profile so a low-tool,
latency-critical agent can opt into speech-to-speech per session.

## Audio recording

Optional, off by default, per-session opt-in.

- LiveKit Egress writes composite or per-participant tracks to S3.
- Object key: `recordings/{userId}/{sessionId}/{trackId}.ogg`.
- SSE-S3 encryption at rest; lifecycle rule expires after a configured retention
  window (default 30 days).
- `VoiceSession.recordingKey` stores the pointer; deleting the session deletes
  the object via a worker job.

Recording is the highest-sensitivity data in the system. It is opt-in and
visibly indicated in the UI for the entire duration — see
[08-security.md](08-security.md).

## Observability

Voice failures are hard to reproduce, so instrumentation has to be good enough to
diagnose from telemetry alone.

**Per-turn spans** — `turn.total` with children: `vad.endpoint`, `stt.final`,
`context.build` (with a `prefetch_hit` attribute), `llm.ttft`, `llm.total`,
`tool.{name}`, `tts.ttfb`, `audio.publish`.

**Metrics:**

| Metric | Type | Alert |
|---|---|---|
| `voice_turn_first_audio_ms` | histogram | p95 > 1500ms |
| `voice_turn_ttft_ms` | histogram | p95 > 900ms |
| `voice_interruptions_total` | counter | rate > 40% of turns — suggests the agent is too verbose or endpointing is too slow |
| `voice_session_duration_seconds` | histogram | — |
| `voice_provider_failover_total` | counter | any sustained rate |
| `voice_turn_errors_total{stage}` | counter | > 1% |
| `voice_active_sessions` | gauge | capacity planning |

Interruption rate is the most useful quality signal in the whole system. A sharp
rise usually means responses got too long or endpointing regressed — both are
things users feel immediately and neither shows up in error rates.
