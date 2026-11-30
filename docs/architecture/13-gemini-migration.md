# 13 — Gemini migration

MindOS runs entirely on Gemini. There is no second provider and no fallback
path to one: a partial migration is how two prompt dialects, two tool formats
and two token-accounting schemes end up coexisting, which is a worse state than
being down.

This document records what changed, what it cost, and the decisions that are
not obvious from the diff.

## What moved

| Concern | Before | After |
|---|---|---|
| Agent reasoning | `openai` SDK, non-streaming | `@mindos/gemini`, streaming |
| Tool calling | OpenAI `tools` / `tool` role | Gemini `functionDeclarations` / `functionResponse` |
| Embeddings | `text-embedding-3-small`, 1536-dim | `gemini-embedding-001`, 768-dim |
| Memory extraction | `gpt-4o-mini` + JSON prompt | `gemini-3.5-flash-lite` + `responseSchema` |
| Voice fallback LLM | `livekit-plugins-openai` | `livekit-plugins-google` |
| STT / TTS | LiveKit inference gateway | unchanged — see below |

Speech recognition is the one model call that is not Gemini. Adaptive
interruption detection requires streaming transcripts *with word-level
alignment*, and Gemini exposes no STT endpoint that provides both. Routing it
there would cost barge-in quality, which is the property the voice experience is
built around.

## `packages/gemini`

One egress point for every Node process. It concentrates rate budgeting, retry
classification, streaming normalisation and schema sanitisation so feature code
depends on an interface it can fake, and there is exactly one place to change
when a model or a quota does.

Consumers (`apps/api`, `apps/worker`) never import `@google/genai` directly.

## Four things Gemini does differently

These are not stylistic differences; each one silently breaks a naive port.

1. **No `system` role.** System text is a top-level `systemInstruction` field,
   not a turn. Injecting it as a user turn instead — the obvious translation —
   makes retrieved documents indistinguishable from things the user said, which
   is exactly the confusion the `SAFETY` prompt fragment exists to prevent.

2. **The assistant role is `model`.** Message arrays are not shape-compatible
   with the OpenAI ones, which is why `GeminiContent` is deliberately not
   structurally assignable to the old type.

3. **Tool results are `functionResponse` parts on a `user` turn.** There is no
   `tool` role, and the `response` field must be an object — a bare string is
   rejected.

4. **Schemas are an OpenAPI subset, not JSON Schema.** `additionalProperties`,
   `$ref`, `oneOf`, `minLength` and friends are rejected, and one unsupported
   keyword fails the *entire request* rather than the offending tool. Since MCP
   tool schemas come from servers we do not control, they are sanitised
   (`packages/gemini/src/tools.ts`) and a tool that cannot be represented is
   dropped. Degraded capability beats a failed turn.

## Free-tier economics

The free tier enforces requests-per-minute and requests-per-day server-side
across every process sharing a key. Discovering that ceiling as a 429
mid-utterance is the worst case for a voice product: the turn stalls, the user
hears silence, and the retry burns another request against the same exhausted
window.

So the budget is modelled locally and callers queue *before* dialling out
(`RateLimiter`). A caller that cannot be admitted before its deadline is told
immediately, which lets the turn degrade — drop retrieval, skip extraction —
instead of stalling. When a 429 happens anyway, the server's own `retryDelay` is
fed back into the bucket so every other in-flight caller queues rather than
piling on.

It is per-process and intentionally conservative. Coordinating buckets through
Redis would put a network round-trip in front of every model call, costing more
latency than the occasional 429 it would prevent.

Three decisions do most of the work on token cost:

- **`thinkingBudget: 0` by default.** Thinking tokens bill as output and can
  multiply a short conversational reply several times over — measured at 239
  thinking tokens for a 12-token reply before this was applied. Raised
  deliberately, never by default.

  Support is inconsistent: the 2.5 series accepts an explicit `0`, several 3.x
  models reject the field with a bare `400 INVALID_ARGUMENT` naming no
  parameter. Both clients therefore try, and cache the refusal per model — one
  wasted request per model per process, correct thereafter. The default lives
  on `GeminiClient` itself, not only the Nest wrapper, because the worker
  constructs the client directly and extraction is the highest-volume call.
- **`gemini-3.5-flash-lite` for background work.** Extraction and summarisation
  are classification tasks with nobody waiting on them, and they are the
  highest-volume model calls in the system.
- **History is never resent wholesale.** Eight verbatim turns; everything older
  is represented by the rolling summary and retrieved memories. Sending raw
  history would pay for the same information twice.

## Model availability is per-key

`gemini-2.5-flash` and `-flash-lite` return `404 NOT_FOUND` — *"no longer
available to new users"* — on keys created recently, while still appearing in
`models.list()`. Listing a model is therefore not evidence you can call it.

Defaults are `gemini-3.5-flash` (conversation) and `gemini-3.5-flash-lite`
(background), both verified against a live key. All model ids are env-driven
(`GEMINI_CHAT_MODEL`, `GEMINI_UTILITY_MODEL`), so moving is a config change.

## The embedding migration

`20260728120000_gemini_embeddings_768` truncates the `embeddings` table.

This is not avoidable. Embeddings from different model families are not
comparable: keeping the old rows and querying them with a Gemini vector does not
error, it returns confidently wrong neighbours — a far worse failure than an
empty index. Source rows (notes, files, memories) are untouched; only the
derived vectors go.

768 rather than the full 3072: `gemini-embedding-001` is trained with Matryoshka
representation learning, so a 768-dim prefix retains almost all retrieval quality
while quartering storage and index size. Truncated vectors are **not**
normalised by the API, so both clients L2-normalise before writing — cosine
distance over un-normalised vectors is not the similarity pgvector's `<=>`
operator assumes it is computing.

Recovery:

```bash
pnpm --filter @mindos/database db:migrate:deploy
pnpm --filter @mindos/database reembed
```

The backfill goes through the AI service's `/ingest` endpoint rather than
embedding directly, so chunking, task type, dimensionality and the write path
are the ones production uses. It is deliberately serial — a parallel backfill
would spend the day's quota in minutes and starve live traffic — and resumable,
so interrupting it is safe.

Until it finishes, semantic search and long-term memory retrieval return
nothing. Both callers degrade rather than fail, so the assistant keeps working
with reduced recall.

## What else changed while the hood was up

Three gaps became load-bearing under the new design and were closed:

- **The turn runtime now streams.** It previously awaited a whole completion,
  so `onToken` fired once with the full reply and "time to first token" was
  really time to last token. Voice cannot work that way.
- **The browser client speaks incrementally.** It listened for the final reply
  only and dropped `agent:token` entirely, which discarded the whole benefit of
  streaming. `SpeechQueue` now speaks on sentence boundaries.
- **Long-term memory retrieval is wired.** `ContextBuilderService` carried a
  TODO saying it needed an embeddings endpoint on `AiPort`; that endpoint now
  exists (`/embed`), so retrieved memories reach the model and
  `retrievedMemoryIds` is populated for the first time.

`VoiceAgentService` was deleted rather than ported. It duplicated the runtime's
job without turn persistence, cancellation or circuit breaking, and maintaining
two Gemini tool-calling loops would have guaranteed drift.

## Session bootstrap

Opening a conversation loads profile, graph highlights and the previous
session's summary in one parallel batch, then greets — before the user has said
anything, which is what lets the first exchange reference prior context.

The greeting is templated, not generated. A model call there would add a round
trip at the moment the user is most latency-sensitive and spend quota on a
sentence whose content we already know. Personalisation comes from the loaded
context (`buildGreeting` in `conversation.service.ts`).
