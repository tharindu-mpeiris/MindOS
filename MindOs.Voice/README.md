# MindOs.Voice

The MindOS voice agent: a natural spoken conversation that can operate the MindOS app.

It is a [LiveKit Agents](https://docs.livekit.io/agents/) worker. It joins a room only when
`MindOs.Service` dispatches it, which happens when the browser joins with a token carrying that
dispatch. It stays Python because the VAD, semantic turn detection and noise-cancellation plugins
ship for Python and Node only.

## How a conversation flows

```
Browser (MindOs.UI)           MindOs.Service                LiveKit            MindOs.Voice
──────────────────            ──────────────                ───────            ────────────
POST /api/voice/sessions ──▶  opens the session, signs a
                              join token that dispatches
                ◀──────────── the "mindos" agent
join room + mic  ─────────────────────────────────────────▶ room created ──▶ agent dispatched
                                                                            greets from the screen
speech ──────────────────────────────────────────────────▶ audio ─────────▶ STT → Gemini → TTS
        ◀──────────────────── RPC "mindos.command" (click, type, app action) ◀─ tool call
answer + new screen ─────────────────────────────────────────────────────▶ says the outcome
```

The model never touches the app directly. Every action is an RPC to the user's tab, which carries
it out with the app's own code, so validation, confirmations and permissions are exactly the UI's.
The browser also enforces the safety rules: dangerous steps need a spoken yes, and secret fields
refuse typing.

## What makes it feel like a person

- **Turn-taking:** semantic end-of-turn detection waits through "um…" and answers a finished
  sentence immediately.
- **Barge-in:** the user can interrupt at any time, but "mhm" or "yeah" is treated as agreement.
  A cough doesn't cost them the answer, because the agent resumes after a false interruption.
- **No dead air:** soft typing sounds while thinking, and a short "one sec" when a step is slow.
- **First words kept:** the browser buffers audio from the moment the mic opens.
- **Grounded:** every turn arrives with the current screen and plain-language app state, so the
  agent answers "where are we?" without looking first.
- **Style:** short replies, varied acknowledgements, nothing read out as a list, and a greeting
  that uses the local time of day.
- **Polite exit:** a gentle "still there?" after a silence, and a goodbye before hanging up.

## Running it

To have the worker report per-reply latency, interruptions and how each session ended, set
`INTERNAL_SERVICE_TOKEN` in the repo-root `.env` and the same value as `Voice:InternalToken` for
`MindOs.Service`. Without it, nothing is reported and conversations are unaffected.

Credentials come from the repo-root `.env`: `LIVEKIT_URL`, `LIVEKIT_API_KEY` and
`LIVEKIT_API_SECRET`. The models match QA Studio and all run through LiveKit Inference, so no
provider keys are needed: `google/gemini-2.5-flash` (LLM), `deepgram/nova-3` (speech-to-text)
and `cartesia/sonic-2` (voice). Override them with `LLM_MODEL`, `STT_MODEL` and `TTS_MODEL`. `MindOs.Service` needs the same LiveKit values under `Voice:Url`,
`Voice:ApiKey` and `Voice:ApiSecret`.

```bash
cd MindOs.Voice
python -m venv .venv && .venv/Scripts/activate      # source .venv/bin/activate on macOS/Linux
pip install -e ".[dev]"
python -m app.main download-files                   # model weights, once
python -m app.main dev                              # or `lk agent dev` for hot reload
```

## Checks

```bash
ruff check . && mypy app && pytest -q
```

The browser and the worker share one contract, `contracts/voice-protocol.examples.json`.
`tests/test_contract.py` checks this side against it, including every command the tools
actually send. `npm run test:contract` in `MindOs.UI` checks the browser side. Change the
examples first, then both sides.

## Layout

| File | Responsibility |
|---|---|
| `app/main.py` | Worker entrypoint, greeting, silence check-in |
| `app/session.py` | Audio pipeline: VAD, STT, LLM, TTS, turn-taking, barge-in |
| `app/persona.py` | How MindOS talks: the system prompt and the greeting |
| `app/assistant.py` | The agent and its tools |
| `app/browser.py` | RPC bridge to the user's tab |
| `app/protocol.py` | Browser contract; mirrors `MindOs.UI/src/features/voice/lib/protocol.ts` |
| `app/metadata.py` | Who the agent is talking to, from the dispatch token |
| `app/telemetry.py` | Per-reply and end-of-session reports to MindOs.Service |
| `app/config.py` | Settings |
