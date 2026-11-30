# 04 — Agent Runtime

## What exists today

[`voice-agent.service.ts`](../../apps/api/src/modules/agent/voice-agent.service.ts)
is a 137-line loop: build two messages, call `chat.completions`, execute any
tool calls, repeat up to 5 times, return text. It works, and it is the right
shape to start from. What it lacks is everything that makes an agent survivable
in production:

- No persistence — a turn leaves no trace beyond the chat message.
- No cancellation — an in-flight turn cannot be interrupted, which makes
  barge-in impossible.
- No memory — the `Memory` table exists and nothing reads it.
- No tool safety — `add_concept` (a write) executes as freely as `search_knowledge`.
- No recovery — a thrown tool error propagates and kills the turn.
- Fixed prompt, single agent, no handoff.

## The turn pipeline

```mermaid
graph TD
    IN["User input<br/>(transcript or text)"] --> CTX["Context Builder"]

    subgraph par["Parallel fan-out — budget 120ms p95"]
        WM["Working memory<br/>Redis turn buffer"]
        LTM["Long-term memory<br/>pgvector + decay rank"]
        RAG["RAG retrieval<br/>hybrid + rerank"]
        SYS["Agent profile<br/>prompt + tool allowlist"]
    end

    CTX --> WM & LTM & RAG & SYS
    WM & LTM & RAG & SYS --> BUDGET["Token budgeter<br/>truncate by priority"]
    BUDGET --> REASON["Reasoning<br/>Gemini 2.5 Flash streaming"]

    REASON --> DECIDE{"Tool calls?"}
    DECIDE -->|no| GEN["Response generation<br/>stream to TTS / UI"]
    DECIDE -->|yes| SELECT["Tool selection<br/>registry resolve"]

    SELECT --> CLASS{"Side effect<br/>class"}
    CLASS -->|READ| EXEC["Execute"]
    CLASS -->|WRITE / EXTERNAL| CONFIRM["Confirmation gate"]
    CONFIRM -->|approved| EXEC
    CONFIRM -->|declined| REASON

    EXEC --> SRC{"Source"}
    SRC -->|builtin| BI["In-process handler"]
    SRC -->|mcp| MCP["MCP client"]
    SRC -->|http| BIZ["Business API"]

    BI & MCP & BIZ --> RESULT["Normalize result<br/>+ persist ToolExecution"]
    RESULT --> REASON

    GEN --> PERSIST["Persist AgentTurn"]
    PERSIST --> POST["Enqueue: memory extract,<br/>graph extract, summarize"]
```

Everything after `PERSIST` is asynchronous. Memory writes must never sit on the
critical path — a 300ms embedding call to store a fact is 300ms of dead air.

## State machine

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> LISTENING: speech detected
    LISTENING --> TRANSCRIBING: partial results
    TRANSCRIBING --> LISTENING: still speaking
    TRANSCRIBING --> CONTEXT_BUILD: turn end detected
    CONTEXT_BUILD --> REASONING: context ready
    REASONING --> TOOL_EXEC: tool calls emitted
    TOOL_EXEC --> AWAITING_CONFIRM: write/external tool
    AWAITING_CONFIRM --> TOOL_EXEC: approved
    AWAITING_CONFIRM --> REASONING: declined
    TOOL_EXEC --> REASONING: results returned
    REASONING --> RESPONDING: final content
    RESPONDING --> SPEAKING: first audio chunk
    SPEAKING --> IDLE: playback complete

    LISTENING --> INTERRUPTED: barge-in
    REASONING --> INTERRUPTED: barge-in
    TOOL_EXEC --> INTERRUPTED: barge-in
    RESPONDING --> INTERRUPTED: barge-in
    SPEAKING --> INTERRUPTED: barge-in
    INTERRUPTED --> LISTENING: state reconciled

    REASONING --> RECOVERING: model error
    TOOL_EXEC --> RECOVERING: tool failure
    RECOVERING --> REASONING: retry
    RECOVERING --> HANDOFF: budget exhausted
    HANDOFF --> [*]

    CONTEXT_BUILD --> FAILED: unrecoverable
    FAILED --> IDLE: session continues
```

The transitions that matter and are easy to get wrong:

- **Every active state can be interrupted.** Including `TOOL_EXEC` — a user
  should be able to cut off a slow search. This means every stage needs an
  `AbortSignal`, threaded from the turn down through the LLM stream, the tool
  executor, and the HTTP clients.
- **`INTERRUPTED` reconciles before returning to `LISTENING`.** It is not a
  simple reset. See [reconciliation](#interrupt-reconciliation).
- **`FAILED` returns to `IDLE`, not to `[*]`.** A failed turn must not end the
  session; the user should be able to just try again.

Implementation:

```ts
export type TurnState =
  | 'IDLE' | 'LISTENING' | 'TRANSCRIBING' | 'CONTEXT_BUILD'
  | 'REASONING' | 'TOOL_EXEC' | 'AWAITING_CONFIRM'
  | 'RESPONDING' | 'SPEAKING'
  | 'INTERRUPTED' | 'RECOVERING' | 'HANDOFF' | 'FAILED';

const TRANSITIONS: Record<TurnState, readonly TurnState[]> = {
  IDLE:             ['LISTENING', 'CONTEXT_BUILD'],
  LISTENING:        ['TRANSCRIBING', 'INTERRUPTED', 'IDLE'],
  TRANSCRIBING:     ['LISTENING', 'CONTEXT_BUILD', 'INTERRUPTED'],
  CONTEXT_BUILD:    ['REASONING', 'FAILED', 'INTERRUPTED'],
  REASONING:        ['TOOL_EXEC', 'RESPONDING', 'RECOVERING', 'INTERRUPTED'],
  TOOL_EXEC:        ['REASONING', 'AWAITING_CONFIRM', 'RECOVERING', 'INTERRUPTED'],
  AWAITING_CONFIRM: ['TOOL_EXEC', 'REASONING', 'INTERRUPTED'],
  RESPONDING:       ['SPEAKING', 'IDLE', 'INTERRUPTED'],
  SPEAKING:         ['IDLE', 'INTERRUPTED'],
  INTERRUPTED:      ['LISTENING', 'IDLE'],
  RECOVERING:       ['REASONING', 'HANDOFF', 'FAILED'],
  HANDOFF:          ['IDLE'],
  FAILED:           ['IDLE'],
} as const;
```

Illegal transitions throw and are logged as bugs — silently allowing them is how
a state machine degrades into a set of booleans.

## Context builder

The highest-leverage component in the system. It decides what the model sees,
and it must do so within a hard latency budget.

```ts
export interface TurnContext {
  system: string;              // agent profile + capability description
  history: ContextMessage[];   // working memory, compacted
  memories: RetrievedMemory[]; // long-term, decay-ranked
  documents: RetrievedChunk[]; // RAG, reranked
  tools: ToolDescriptor[];     // resolved, filtered by agent allowlist
  metadata: { turnId: string; sessionId: string; locale: string; modality: 'voice' | 'text' };
}
```

### Parallel assembly

All four sources are independent. Fetching them sequentially costs ~400ms;
in parallel it costs the slowest (~120ms).

```ts
async build(input: TurnInput, signal: AbortSignal): Promise<TurnContext> {
  const [history, memories, documents, profile] = await Promise.all([
    this.working.load(input.sessionId, signal),
    this.longTerm.retrieve(input.userId, input.text, { limit: 8, signal }),
    this.rag.retrieve(input.userId, input.text, { limit: 6, signal }),
    this.profiles.resolve(input.agentId, signal),
  ]);

  return this.budgeter.fit({ history, memories, documents, profile, modality: input.modality });
}
```

### Speculative prefetch

In voice mode, retrieval starts on a **stable interim transcript** — before the
user has stopped talking. By the time the turn detector fires, context is
usually already warm.

```ts
// Fires on interim results when the transcript stops changing meaningfully
onStablePartial(text: string) {
  if (text.length < 12) return;                        // too short to be predictive
  if (levenshtein(text, this.lastPrefetch) < 8) return; // not enough new signal
  this.lastPrefetch = text;
  this.prefetch = this.buildContext(text, this.abort.signal).catch(() => null);
}
```

On the final transcript, if the prefetched context was built from a transcript
with high similarity to the final one, reuse it; otherwise rebuild. Typical hit
rate is 60–75%, removing ~120ms from the majority of turns.

Cost: some wasted retrieval calls. At the scale of one embedding + one KNN query
this is far cheaper than the latency it buys.

### Token budgeting

Context is not unbounded. Allocate by priority and truncate the lowest tier
first:

| Tier | Share | Truncation |
|---|---|---|
| System + agent profile | fixed | never |
| Tool schemas | fixed | drop tools outside the agent allowlist |
| Recent turns (last 4) | 25% | never — conversational coherence depends on it |
| Long-term memories | 15% | drop lowest-ranked |
| RAG chunks | 35% | drop lowest-scored |
| Older history (summarized) | 25% | compact further |

Voice mode uses a **tighter budget** than text. Longer context raises
time-to-first-token, and in conversation that is felt directly. Target ~6k
tokens for voice against ~16k for text.

## Prompt management

Prompts are versioned artifacts, not string literals. The current hardcoded
`SYSTEM_PROMPT` constant cannot be A/B tested, rolled back, or diffed against a
quality regression.

```
apps/api/src/modules/agent/prompts/
├── registry.ts                 # id + version → template
├── templates/
│   ├── voice-assistant.v3.md
│   ├── triage.v1.md
│   ├── knowledge-specialist.v2.md
│   └── fragments/
│       ├── voice-style.md      # "1-4 sentences, spoken aloud, no markdown"
│       ├── tool-guidance.md
│       └── safety.md
└── compose.ts                  # fragment assembly + variable interpolation
```

```ts
export interface PromptTemplate {
  id: string;
  version: number;
  fragments: string[];
  variables: z.ZodType<Record<string, unknown>>;   // validated before render
  modality: 'voice' | 'text' | 'both';
}
```

Rules that earn their keep:

- The active version per agent lives in `Agent.config`, so rollback is a DB
  update, not a deploy.
- Every `AgentTurn` records `promptId` and `promptVersion`. Without this you
  cannot attribute a quality regression to a prompt change.
- Voice fragments explicitly forbid markdown, lists, and URLs — a TTS engine
  reading "asterisk asterisk important asterisk asterisk" is a bad day.

## Tool registry

One descriptor format for three sources. The registry is the single authority on
what an agent can do.

```ts
export type ToolSource = 'builtin' | 'mcp' | 'http';
export type SideEffect = 'READ' | 'WRITE' | 'EXTERNAL';

export interface ToolDescriptor {
  name: string;                       // unique, snake_case
  description: string;                // the model reads this — treat as prompt
  parameters: z.ZodType<unknown>;     // → JSON Schema for the model
  source: ToolSource;

  sideEffect: SideEffect;
  requiresConfirmation: boolean;      // implied true for WRITE/EXTERNAL in voice
  idempotent: boolean;

  timeoutMs: number;
  retry: RetryPolicy;
  costHint: 'low' | 'medium' | 'high';   // informs speculative execution

  execute(args: unknown, ctx: ToolContext): Promise<ToolResult>;
}

export interface ToolContext {
  userId: string;
  turnId: string;
  sessionId: string;
  signal: AbortSignal;                // cancellation on barge-in
  onProgress: (label: string, detail?: string) => void;
}
```

### Side-effect classification

This is the safety mechanism that today's implementation lacks entirely.

| Class | Meaning | Voice behavior |
|---|---|---|
| `READ` | No state change. Search, fetch, list. | Execute immediately |
| `WRITE` | Mutates MindOS state. Create note, add graph concept. | Readback + confirm |
| `EXTERNAL` | Reaches a third-party system. Send email, create ticket, call a business API. | Explicit readback + confirm, always |

The confirmation gate matters more in voice than text. A spoken "yeah" is a weak
signal — it may be a filler word, a response to something else, or a
transcription error. Confirmation for `EXTERNAL` tools uses **explicit readback**:

> "I'll send an email to sarah@acme.com with the subject 'Q3 numbers'. Should I send it?"

and requires an affirmative that the model classifies with a dedicated,
constrained call — not a substring match on "yes".

`READ` tools skipping confirmation is what keeps the interaction fast. The
classification is what lets you be fast and safe at the same time.

### Registry assembly

```ts
@Injectable()
export class ToolRegistry {
  async resolve(userId: string, agentId: string, signal: AbortSignal): Promise<ToolDescriptor[]> {
    const [builtin, mcp, http] = await Promise.all([
      this.builtin.list(),
      this.mcp.discover(userId, signal).catch(() => []),   // degrade, never fail the turn
      this.business.list(userId).catch(() => []),
    ]);

    const agent = await this.agents.get(agentId);
    const allowed = new Set(agent.tools);

    return [...builtin, ...mcp, ...http]
      .filter((t) => allowed.size === 0 || allowed.has(t.name))
      .filter((t) => this.breakers.isClosed(t.name));   // hide tripped tools
  }
}
```

Two behaviors worth calling out. MCP discovery failure **drops those tools
rather than failing the turn** — an unreachable MCP server should degrade
capability, not break the conversation. And tools whose circuit breaker is open
are removed from the schema entirely, so the model does not repeatedly attempt
something that is currently broken.

### Execution

```ts
async execute(tool: ToolDescriptor, args: unknown, ctx: ToolContext): Promise<ToolResult> {
  const parsed = tool.parameters.safeParse(args);
  if (!parsed.success) {
    // Return the error to the model — it can usually correct itself in one turn.
    return { ok: false, error: 'INVALID_ARGS', detail: parsed.error.message, retryable: true };
  }

  const started = performance.now();
  const key = tool.idempotent ? idempotencyKey(tool.name, parsed.data, ctx.turnId) : undefined;

  try {
    const result = await this.breakers.run(tool.name, () =>
      withRetry(
        () => withTimeout(tool.execute(parsed.data, ctx), tool.timeoutMs, ctx.signal),
        tool.retry,
        ctx.signal,
      ),
    );
    await this.record(ctx, tool, parsed.data, result, performance.now() - started, key);
    return result;
  } catch (err) {
    await this.record(ctx, tool, parsed.data, null, performance.now() - started, key, err);
    return this.toModelError(err);   // structured, so the model can react
  }
}
```

Failures are returned to the model as structured results, not thrown. A model
that receives `{ ok: false, error: 'NOT_FOUND' }` will usually recover
gracefully — "I couldn't find that, could you tell me the project name?" — which
is a far better outcome than a dropped turn.

## Retry and recovery

```ts
export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  retryOn: readonly ErrorClass[];
}

export type ErrorClass =
  | 'TIMEOUT' | 'RATE_LIMIT' | 'UPSTREAM_5XX' | 'NETWORK'   // retryable
  | 'INVALID_ARGS' | 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT'; // not
```

Rules:

- **Never retry a non-idempotent `WRITE`/`EXTERNAL` tool without an idempotency
  key.** Two support tickets from one utterance is a real incident.
- Exponential backoff with full jitter. Synchronized retries after a rate-limit
  event are how a brief throttle becomes an outage.
- Retries are bounded by the **turn deadline**, not just attempt count. A turn
  has a wall-clock budget (default 30s); once exceeded, stop retrying and
  respond with what you have.

### Circuit breakers

Per tool: 5 failures in 30s opens; half-open after 60s; one success closes.
While open, the tool is removed from the registry and the model is told the
capability is unavailable — which produces a graceful "I can't reach the
calendar right now" instead of five failed attempts.

### Error recovery ladder

```mermaid
graph LR
    E["Error"] --> C{"Class"}
    C -->|transient| R1["Retry with backoff"]
    C -->|invalid args| R2["Return to model<br/>for self-correction"]
    C -->|tool unavailable| R3["Reason without the tool"]
    C -->|model failure| R4["Retry once,<br/>reduced context"]
    R1 --> X{"Budget left?"}
    R4 --> X
    X -->|no| H["Human handoff"]
    R2 --> X
    R3 --> X
```

## Memory

Three tiers with different lifetimes and access patterns.

| Tier | Store | Lifetime | Read | Write |
|---|---|---|---|---|
| **Working** | Redis list, `session:{id}:turns` | Session + 1h TTL | Every turn | Every turn, synchronous |
| **Short-term** | Redis, rolling summary | Session + 24h | Every turn | On compaction threshold |
| **Long-term** | Postgres `Memory` + pgvector | Permanent, decayed | Every turn, top-K | Async via worker |

### Working memory and compaction

The turn buffer holds the last N verbatim turns. When it exceeds a token
threshold, the oldest turns are summarized into short-term memory and dropped.

```ts
async append(sessionId: string, turn: TurnRecord): Promise<void> {
  await this.redis.rpush(key(sessionId), JSON.stringify(turn));
  await this.redis.expire(key(sessionId), SESSION_TTL_SECONDS);

  if (await this.estimateTokens(sessionId) > COMPACTION_THRESHOLD) {
    await this.queue.add('compact', { sessionId });   // async — never blocks the turn
  }
}
```

Keeping the last 4 turns verbatim is deliberate. Summarizing recent turns
destroys pronoun resolution and follow-up handling ("do that again", "the second
one"), which is exactly the kind of thing conversation depends on.

### Long-term extraction

After a turn completes, a worker decides what is worth remembering. Not every
utterance produces a memory — indiscriminate storage poisons retrieval.

```ts
// Extraction criteria, evaluated by a cheap model call
// - stable facts about the user (preferences, relationships, ongoing projects)
// - explicit "remember this" requests
// - corrections of previously stored information  → supersede, don't duplicate
// NOT: transient context, questions, small talk, anything already stored
```

Deduplication before insert: embed the candidate, KNN against existing memories,
and if cosine > 0.92, update the existing row's `importance` and `lastUsedAt`
instead of inserting. Without this, "I work at Acme" gets stored fourteen times
and dominates every retrieval.

### Retrieval ranking

Similarity alone is wrong — it surfaces stale, unimportant facts. Blend three
signals (see `MemoryRankingService` in [03-backend.md](03-backend.md#domain-services)):

```
score = 0.55 · cosine + 0.25 · exp(-ageDays / halfLife) + 0.20 · importance
```

Retrieved memories have `lastUsedAt` bumped asynchronously, so frequently
relevant facts resist decay — a lightweight reinforcement signal.

## Multi-agent orchestration

Supervisor pattern. A cheap, fast triage agent routes; specialists do the work.

```mermaid
graph TD
    IN["Utterance"] --> T["Triage agent<br/>fast model, no tools"]
    T --> R{"Route"}
    R -->|knowledge| K["Knowledge specialist<br/>RAG + notes + files"]
    R -->|task| TA["Task specialist<br/>tasks + calendar"]
    R -->|system| S["System specialist<br/>MCP + business APIs"]
    R -->|chitchat| G["General<br/>no tools, low latency"]

    K & TA & S & G --> H{"Handoff needed?"}
    H -->|yes| T
    H -->|no| OUT["Response"]
```

**Handoff is a tool**, not orchestration logic outside the model:

```ts
{
  name: 'handoff_to',
  description: 'Transfer to a specialist agent better suited to the request.',
  parameters: z.object({
    agent: z.enum(['knowledge', 'task', 'system', 'general']),
    reason: z.string(),
    context: z.string().describe('What the next agent needs to know'),
  }),
  sideEffect: 'READ',
  requiresConfirmation: false,
}
```

State is shared through the session, not re-derived: the specialist inherits
working memory, the turn id, and the transcript. Handoffs are capped at **2 per
turn** — an unbounded handoff loop is a real failure mode and burns the latency
budget with nothing to show.

**Trade-off.** Triage adds ~150–250ms. It is worth it when specialists have
large, distinct tool sets, because a single agent carrying 40 tool schemas is
both slower and measurably worse at selection. Below roughly 15 tools, skip
triage and use one agent — the routing cost exceeds the benefit. Start
single-agent; introduce triage when the tool count crosses that threshold.

## Human handoff

Triggers:

| Trigger | Threshold |
|---|---|
| Explicit request | "talk to a human", "get me support" |
| Repeated failure | 3 failed tool attempts on the same intent |
| Low confidence | Agent self-reports uncertainty twice consecutively |
| Frustration signal | Sentiment classifier over the last 3 turns |
| Policy topic | Configured escalation keywords |
| Turn budget | Wall-clock exceeded with no resolution |

On handoff the runtime freezes the session, snapshots the full context (a
transcript, the tool trace, retrieved memories, and a generated summary), emits
`session.handoff`, and — in voice — keeps the LiveKit room alive so a human can
join the same room. Tearing down the call and asking the user to redial is the
worst version of this.

## Interrupt reconciliation

The subtlest part of the runtime. When barge-in fires mid-response:

1. **Stop audio immediately.** Halt TTS synthesis and flush the egress buffer.
   Audio already in the jitter buffer will still play — this is why the spoken
   duration must be measured, not assumed.
2. **Abort the model stream.** `AbortController` on the completion request.
3. **Compute what was actually heard.** The voice worker reports `spokenMs`;
   map that back to a character offset in the generated text using the TTS
   engine's timing marks (or a words-per-minute estimate as a fallback).
4. **Truncate the assistant message to that offset**, and persist it flagged as
   `interrupted`.
5. Roll back nothing on the tool side — `WRITE` tools that already committed
   stay committed. Record them on the turn so the model knows what happened.
6. Transition to `LISTENING`.

Step 4 is the one that gets skipped and it is the one that matters most. If the
full generated text is persisted, the model's next turn assumes the user heard a
paragraph they never heard, and the conversation desynchronizes in a way that is
extremely hard to debug from logs.

```ts
async interrupt(turnId: string, spokenMs: number): Promise<void> {
  const turn = this.active.get(turnId);
  if (!turn) return;

  turn.abort.abort();
  const spokenText = this.timing.textSpokenBy(turn.generated, spokenMs);

  await this.turns.finalize(turnId, {
    response: spokenText,
    fullResponse: turn.generated,   // kept for analytics, never sent back to the model
    status: 'INTERRUPTED',
    interruptedAtMs: spokenMs,
  });

  turn.transition('INTERRUPTED');
  turn.transition('LISTENING');
}
```
