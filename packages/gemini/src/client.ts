import {
  GoogleGenAI,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Schema,
  type Tool,
} from '@google/genai';
import {
  classifyGeminiError,
  GeminiError,
  type GeminiErrorClass,
} from './errors';
import {
  DEFAULT_CHAT_MODEL,
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  type EmbeddingTaskType,
} from './models';
import { RateLimiter, sleep } from './rate-limiter';
import type { GeminiFunctionDeclaration } from './tools';
import {
  EMPTY_USAGE,
  type GeminiContent,
  type GeminiFunctionCall,
  type GeminiStreamEvent,
  type GeminiUsage,
  type GenerateParams,
  type GenerateResult,
} from './types';

export interface GeminiClientOptions {
  apiKey: string;
  defaultModel?: string;
  embeddingModel?: string;
  embeddingDimensions?: number;
  /**
   * Applied when a call does not specify one. Defaults to 0 — see
   * `GenerateParams.thinkingBudget` for why off is the right default.
   *
   * This lives on the client rather than only in the Nest wrapper because the
   * worker constructs `GeminiClient` directly, and extraction is the highest
   * volume model call in the system. A default that only existed in the API
   * layer would silently leave background jobs paying for reasoning tokens.
   */
  defaultThinkingBudget?: number;
  /** Injectable for tests and for sharing one budget across several clients. */
  rateLimiter?: RateLimiter;
  /** Attempts per call, including the first. */
  maxAttempts?: number;
  onRetry?: (info: {
    attempt: number;
    errorClass: GeminiErrorClass;
    delayMs: number;
    model: string;
  }) => void;
}

/** Embedding batch ceiling. The API rejects larger payloads outright. */
const MAX_EMBED_BATCH = 100;

const DEFAULT_MAX_ATTEMPTS = 3;

/**
 * The single egress point to Gemini for every Node process in MindOS.
 *
 * Everything model-specific is concentrated here — rate budgeting, retry
 * classification, streaming normalisation, the thinking-budget default — so
 * feature code depends on an interface it can fake, and there is exactly one
 * place to change when a model or a quota does.
 *
 * Streaming is the primary path and `generate` is implemented on top of it.
 * A voice assistant must start speaking before generation finishes, and having
 * a separate non-streaming code path is how the two silently diverge.
 */
export class GeminiClient {
  /**
   * Models observed to reject a `thinkingConfig`.
   *
   * Static so the discovery is made once per process rather than once per
   * client instance — the API's answer is a property of the model, not of who
   * is asking.
   */
  private static readonly thinkingUnsupported = new Set<string>();

  private readonly genai: GoogleGenAI;
  private readonly limiter: RateLimiter;
  private readonly defaultModel: string;
  private readonly embeddingModel: string;
  private readonly embeddingDimensions: number;
  private readonly defaultThinkingBudget: number;
  private readonly maxAttempts: number;
  private readonly onRetry?: GeminiClientOptions['onRetry'];

  constructor(options: GeminiClientOptions) {
    if (!options.apiKey) {
      throw new GeminiError('GEMINI_API_KEY is required', 'AUTH');
    }
    this.genai = new GoogleGenAI({ apiKey: options.apiKey });
    this.limiter = options.rateLimiter ?? new RateLimiter();
    this.defaultModel = options.defaultModel ?? DEFAULT_CHAT_MODEL;
    this.embeddingModel = options.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
    this.embeddingDimensions =
      options.embeddingDimensions ?? EMBEDDING_DIMENSIONS;
    this.defaultThinkingBudget = options.defaultThinkingBudget ?? 0;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.onRetry = options.onRetry;
  }

  /** Remaining local budget — callers use this to decide whether to degrade. */
  budget(model = this.defaultModel): { minuteRemaining: number; dayRemaining: number } {
    return this.limiter.snapshot(model);
  }

  /**
   * Stream one generation.
   *
   * Retries wrap the *establishment* of the stream, not its consumption: once
   * tokens have been emitted downstream, replaying from scratch would duplicate
   * speech the user already heard. A mid-stream failure is therefore surfaced,
   * not retried.
   */
  async *streamGenerate(
    params: GenerateParams,
  ): AsyncIterable<GeminiStreamEvent> {
    const model = params.model ?? this.defaultModel;
    const resolved: GenerateParams = {
      ...params,
      thinkingBudget: params.thinkingBudget ?? this.defaultThinkingBudget,
    };
    const stream = await this.withRetry(model, resolved, () =>
      this.openStreamWithThinkingFallback(model, resolved),
    );

    let usage: GeminiUsage = { ...EMPTY_USAGE };

    try {
      for await (const chunk of stream) {
        if (resolved.signal?.aborted) throw abortError();

        const text = readText(chunk);
        if (text) yield { type: 'text', text };

        for (const call of readFunctionCalls(chunk)) {
          yield { type: 'functionCall', call };
        }

        const chunkUsage = readUsage(chunk);
        // Usage is cumulative per chunk, so the last one wins rather than
        // accumulating — summing would multiply the reported cost.
        if (chunkUsage) usage = chunkUsage;
      }
    } catch (err) {
      throw classifyGeminiError(err);
    }

    yield { type: 'usage', usage };
  }

  /**
   * Collect a full generation.
   *
   * For off-the-critical-path work — extraction, summarisation, the greeting —
   * where there is no one waiting on the first token.
   */
  async generate(params: GenerateParams): Promise<GenerateResult> {
    let text = '';
    const functionCalls: GeminiFunctionCall[] = [];
    let usage: GeminiUsage = { ...EMPTY_USAGE };

    for await (const event of this.streamGenerate(params)) {
      if (event.type === 'text') text += event.text;
      else if (event.type === 'functionCall') functionCalls.push(event.call);
      else usage = event.usage;
    }

    return { text, functionCalls, usage };
  }

  /**
   * Generate and parse JSON.
   *
   * Uses native structured output rather than prompt-level "reply with JSON"
   * instructions, which fail often enough to matter at extraction volume.
   */
  async generateJson<T>(
    params: GenerateParams & { responseSchema?: GenerateParams['responseSchema'] },
  ): Promise<T | null> {
    const result = await this.generate({
      ...params,
      responseMimeType: 'application/json',
    });
    return parseJsonLoose<T>(result.text);
  }

  /**
   * Embed texts, preserving input order.
   *
   * `taskType` is not optional by accident: this model family embeds queries
   * and documents into deliberately asymmetric spaces, and getting it backwards
   * degrades recall without producing any error.
   */
  async embed(
    texts: readonly string[],
    opts: {
      taskType: EmbeddingTaskType;
      model?: string;
      signal?: AbortSignal;
      deadlineAt?: number;
    },
  ): Promise<number[][]> {
    if (texts.length === 0) return [];

    const model = opts.model ?? this.embeddingModel;
    const out: number[][] = [];

    for (let i = 0; i < texts.length; i += MAX_EMBED_BATCH) {
      const batch = texts.slice(i, i + MAX_EMBED_BATCH);
      const vectors = await this.withRetry(
        model,
        { signal: opts.signal, deadlineAt: opts.deadlineAt },
        async () => {
          const response = await this.genai.models.embedContent({
            model,
            contents: batch.map((text) => ({
              role: 'user',
              parts: [{ text }],
            })),
            config: {
              taskType: opts.taskType,
              outputDimensionality: this.embeddingDimensions,
              abortSignal: opts.signal,
            },
          });

          const embeddings = response.embeddings ?? [];
          if (embeddings.length !== batch.length) {
            // A short response would silently misalign vectors with their
            // source text, poisoning retrieval in a way nothing downstream
            // can detect.
            throw new GeminiError(
              `Embedding count mismatch: sent ${batch.length}, received ${embeddings.length}`,
              'UPSTREAM',
            );
          }
          return embeddings.map((e) => normalize(e.values ?? []));
        },
      );
      out.push(...vectors);
    }

    return out;
  }

  /** Convenience for the overwhelmingly common single-text case. */
  async embedOne(
    text: string,
    opts: {
      taskType: EmbeddingTaskType;
      model?: string;
      signal?: AbortSignal;
      deadlineAt?: number;
    },
  ): Promise<number[]> {
    const [vector] = await this.embed([text], opts);
    return vector ?? [];
  }

  // ── internals ─────────────────────────────────────────────────────────────

  /**
   * Open the stream, degrading gracefully when the model rejects a thinking
   * budget.
   *
   * `thinkingBudget: 0` is the single biggest token saving available — it stops
   * the model billing reasoning tokens as output on a one-line conversational
   * reply. But support is inconsistent across the model families: the 2.5
   * series accepts it, several 3.x models reject the field outright with a bare
   * `400 INVALID_ARGUMENT` that names no offending parameter.
   *
   * Hardcoding either behaviour is wrong. Sending it always breaks on 3.x;
   * never sending it silently pays for thinking everywhere. So we try, and on
   * the first rejection we remember that this model refuses and stop asking —
   * one wasted request per model per process, then correct forever after.
   */
  private async openStreamWithThinkingFallback(
    model: string,
    params: GenerateParams,
  ): Promise<AsyncIterable<GenerateContentResponse>> {
    const wantsThinkingConfig =
      params.thinkingBudget !== undefined &&
      !GeminiClient.thinkingUnsupported.has(model);


    try {
      return await this.openStream(model, params, wantsThinkingConfig);
    } catch (err) {
      const error = classifyGeminiError(err);
      if (!wantsThinkingConfig || error.errorClass !== 'INVALID_REQUEST') {
        throw error;
      }
      GeminiClient.thinkingUnsupported.add(model);
      return this.openStream(model, params, false);
    }
  }

  private async openStream(
    model: string,
    params: GenerateParams,
    includeThinkingConfig: boolean,
  ): Promise<AsyncIterable<GenerateContentResponse>> {
    // Our schema types mirror the wire format with string literals rather than
    // the SDK's `Type` enum, so consumers never need the SDK on their own
    // dependency list. The enum is nominal, so the boundary needs one cast.
    const tools: Tool[] | undefined = params.tools?.length
      ? [
          {
            functionDeclarations: params.tools as unknown as FunctionDeclaration[],
          },
        ]
      : undefined;

    return this.genai.models.generateContentStream({
      model,
      contents: params.contents as Content[],
      config: {
        systemInstruction: params.systemInstruction,
        temperature: params.temperature,
        maxOutputTokens: params.maxOutputTokens,
        responseMimeType: params.responseMimeType,
        responseSchema: params.responseSchema as Schema | undefined,
        tools,
        // Omitted entirely when unsupported — an explicit `undefined` is still
        // a present key to the SDK's serializer, which is what trips the 400.
        ...(includeThinkingConfig
          ? { thinkingConfig: { thinkingBudget: params.thinkingBudget } }
          : {}),
        abortSignal: params.signal,
      },
    });
  }

  /**
   * Budget-aware retry.
   *
   * Two things distinguish this from a generic backoff. It waits on the local
   * token bucket *before* dialling, so a predictable 429 never happens; and
   * when one happens anyway it feeds the server's own `retryDelay` back into
   * the bucket, so every other in-flight caller queues instead of piling on.
   */
  private async withRetry<T>(
    model: string,
    params: { signal?: AbortSignal; deadlineAt?: number },
    fn: () => Promise<T>,
  ): Promise<T> {
    let lastError: GeminiError | undefined;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      await this.limiter.acquire(model, {
        deadlineAt: params.deadlineAt,
        signal: params.signal,
      });

      try {
        return await fn();
      } catch (err) {
        const error = classifyGeminiError(err);
        lastError = error;

        if (error.errorClass === 'CANCELLED') throw error;
        if (!error.retryable) throw error;
        if (attempt === this.maxAttempts) throw error;

        if (error.retryAfterMs !== undefined) {
          this.limiter.penalize(model, error.retryAfterMs);
        }

        // Server guidance wins over our guess; jitter avoids a thundering herd
        // when several turns hit the same window.
        const backoff = error.retryAfterMs ?? 2 ** attempt * 250;
        const delayMs = backoff + Math.random() * 250;

        if (
          params.deadlineAt !== undefined &&
          Date.now() + delayMs > params.deadlineAt
        ) {
          throw error;
        }

        this.onRetry?.({
          attempt,
          errorClass: error.errorClass,
          delayMs,
          model,
        });
        await sleep(delayMs, params.signal);
      }
    }

    throw lastError ?? new GeminiError('Gemini call failed', 'UNKNOWN');
  }
}

// ── response readers ────────────────────────────────────────────────────────
// The SDK's chunk type is wide and version-sensitive. Reading defensively here
// keeps a minor SDK bump from breaking every call site.

function readText(chunk: unknown): string {
  if (!chunk || typeof chunk !== 'object') return '';
  const record = chunk as Record<string, unknown>;

  if (typeof record['text'] === 'string') return record['text'];

  let text = '';
  for (const part of iterParts(record)) {
    // A thought part is reasoning, not reply — speaking it would be a leak.
    if (part['thought'] === true) continue;
    if (typeof part['text'] === 'string') text += part['text'];
  }
  return text;
}

function readFunctionCalls(chunk: unknown): GeminiFunctionCall[] {
  if (!chunk || typeof chunk !== 'object') return [];
  const record = chunk as Record<string, unknown>;

  // `parts[]` first, and deliberately so. The SDK also offers a `functionCalls`
  // convenience accessor, but it projects each call down to {id, name, args}
  // and drops `thoughtSignature` — which sits on the *part*, as a sibling of
  // `functionCall`. Reading the accessor first meant the signature was never
  // seen, and Gemini 3.x then rejected the follow-up request with a 400.
  const calls: GeminiFunctionCall[] = [];
  for (const part of iterParts(record)) {
    const call = part['functionCall'];
    if (!call || typeof call !== 'object') continue;
    const parsed = toFunctionCall({
      ...(call as Record<string, unknown>),
      thoughtSignature:
        (call as Record<string, unknown>)['thoughtSignature'] ??
        part['thoughtSignature'] ??
        part['thought_signature'],
    });
    if (parsed) calls.push(parsed);
  }
  if (calls.length > 0) return calls;

  // Fallback for shapes that expose calls without parts.
  const direct = record['functionCalls'];
  if (Array.isArray(direct)) {
    for (const call of direct) {
      const parsed = toFunctionCall(call);
      if (parsed) calls.push(parsed);
    }
  }
  return calls;
}

function readUsage(chunk: unknown): GeminiUsage | null {
  if (!chunk || typeof chunk !== 'object') return null;
  const meta = (chunk as Record<string, unknown>)['usageMetadata'];
  if (!meta || typeof meta !== 'object') return null;

  const record = meta as Record<string, unknown>;
  return {
    inputTokens: num(record['promptTokenCount']),
    outputTokens: num(record['candidatesTokenCount']),
    cachedTokens: num(record['cachedContentTokenCount']),
    thoughtTokens: num(record['thoughtsTokenCount']),
  };
}

function* iterParts(record: Record<string, unknown>): Generator<Record<string, unknown>> {
  const candidates = record['candidates'];
  if (!Array.isArray(candidates)) return;
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const content = (candidate as Record<string, unknown>)['content'];
    if (!content || typeof content !== 'object') continue;
    const parts = (content as Record<string, unknown>)['parts'];
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      if (part && typeof part === 'object') yield part as Record<string, unknown>;
    }
  }
}

function toFunctionCall(value: unknown): GeminiFunctionCall | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const name = record['name'];
  if (typeof name !== 'string' || name.length === 0) return null;

  const args = record['args'];
  // The SDK surfaces the signature on the part rather than inside the call, so
  // `toFunctionCall` is given the part when parsing from `parts[]` and the call
  // object when parsing from `functionCalls[]`. Read both spellings.
  const signature =
    record['thoughtSignature'] ?? record['thought_signature'];

  return {
    id: typeof record['id'] === 'string' ? record['id'] : undefined,
    name,
    args:
      args && typeof args === 'object' && !Array.isArray(args)
        ? (args as Record<string, unknown>)
        : {},
    thoughtSignature: typeof signature === 'string' ? signature : undefined,
  };
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * L2-normalise.
 *
 * Required at non-default `outputDimensionality`: truncating a Matryoshka
 * embedding leaves it un-normalised, and cosine distance over un-normalised
 * vectors is not the similarity pgvector's `<=>` assumes it is computing.
 */
function normalize(values: readonly number[]): number[] {
  let sumSquares = 0;
  for (const v of values) sumSquares += v * v;
  if (sumSquares === 0) return [...values];
  const magnitude = Math.sqrt(sumSquares);
  return values.map((v) => v / magnitude);
}

/**
 * Parse JSON that may arrive fenced or with surrounding prose.
 *
 * Structured output makes this rare, but a single malformed extraction should
 * drop one memory, not fail the job.
 */
export function parseJsonLoose<T>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidates = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) candidates.push(fenced[1].trim());

  const firstBrace = trimmed.search(/[[{]/);
  const lastBrace = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      continue;
    }
  }
  return null;
}

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

/** Build a `functionResponse` turn to feed a tool result back to the model. */
export function toolResultContent(
  results: readonly { id?: string; name: string; output: string }[],
): GeminiContent {
  return {
    // Counter-intuitive but correct: tool results are authored by the caller,
    // so they carry the `user` role. There is no `tool` role in this API.
    role: 'user',
    parts: results.map((r) => ({
      functionResponse: {
        id: r.id,
        name: r.name,
        // The field must be an object; a bare string is rejected.
        response: { result: r.output },
      },
    })),
  };
}

/**
 * Build a `model` turn echoing the calls it just made, for history.
 *
 * `thoughtSignature` must survive the round trip: Gemini 3.x returns a 400
 * ("Function call is missing a thought_signature in functionCall parts") when a
 * replayed call has lost it, which fails every tool-using conversation on its
 * second request. It is emitted as a sibling of `functionCall`, matching where
 * the API puts it in the response.
 */
export function functionCallContent(
  calls: readonly GeminiFunctionCall[],
): GeminiContent {
  return {
    role: 'model',
    parts: calls.map((call) => ({
      functionCall: { id: call.id, name: call.name, args: call.args },
      ...(call.thoughtSignature
        ? { thoughtSignature: call.thoughtSignature }
        : {}),
    })),
  };
}
