import type { GeminiFunctionDeclaration, GeminiSchema } from './tools';

/**
 * Conversation turn.
 *
 * Note `model`, not `assistant` — Gemini's role vocabulary differs from
 * OpenAI's, and there is no `system` role at all: system text is a separate
 * top-level field. Adapters converting from OpenAI-shaped history must handle
 * both, which is why this type is deliberately not structurally compatible.
 */
export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export type GeminiPart =
  | { text: string }
  // `thoughtSignature` is a sibling of `functionCall`, not a field inside it —
  // that is where the API both emits and expects it.
  | { functionCall: GeminiFunctionCallPart; thoughtSignature?: string }
  | { functionResponse: GeminiFunctionResponsePart };

export interface GeminiFunctionCallPart {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  /**
   * Opaque token the model attaches to a function call it emitted.
   *
   * Gemini 3.x **rejects the next request with a 400** if a `functionCall` part
   * is replayed in `contents` without the signature it originally carried. It
   * is not optional metadata: dropping it breaks every tool-calling
   * conversation on the second turn.
   */
  thoughtSignature?: string;
}

export interface GeminiFunctionResponsePart {
  id?: string;
  name: string;
  response: Record<string, unknown>;
}

export interface GeminiFunctionCall {
  /** Absent on older models; correlate by name when it is. */
  id?: string;
  name: string;
  args: Record<string, unknown>;
  /**
   * Carried from the response so it can be echoed back when this call is
   * replayed as history. See `GeminiFunctionCallPart.thoughtSignature`.
   */
  thoughtSignature?: string;
}

export interface GeminiUsage {
  inputTokens: number;
  outputTokens: number;
  /** Billed at a discount; tracked separately so caching wins are visible. */
  cachedTokens: number;
  /** Reasoning tokens. Non-zero here means the thinking budget leaked. */
  thoughtTokens: number;
}

export const EMPTY_USAGE: GeminiUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  thoughtTokens: 0,
};

export interface GenerateParams {
  model?: string;
  /** Top-level system text. Not a turn — it does not go in `contents`. */
  systemInstruction?: string;
  contents: GeminiContent[];
  tools?: GeminiFunctionDeclaration[];
  temperature?: number;
  maxOutputTokens?: number;
  /** Set to `application/json` with a `responseSchema` for structured output. */
  responseMimeType?: 'text/plain' | 'application/json';
  responseSchema?: GeminiSchema;
  /**
   * Reasoning budget, in tokens. `0` disables thinking entirely.
   *
   * Defaults to 0 across MindOS: thinking tokens are billed as output and can
   * multiply a short conversational reply several times over, which on a free
   * tier is the difference between a working assistant and an exhausted quota.
   * Raise it deliberately for genuinely hard reasoning, never by default.
   */
  thinkingBudget?: number;
  signal?: AbortSignal;
  /** Wall-clock instant past which admission should fail rather than queue. */
  deadlineAt?: number;
}

export type GeminiStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'functionCall'; call: GeminiFunctionCall }
  | { type: 'usage'; usage: GeminiUsage };

export interface GenerateResult {
  text: string;
  functionCalls: GeminiFunctionCall[];
  usage: GeminiUsage;
}
