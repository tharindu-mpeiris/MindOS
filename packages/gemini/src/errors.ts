/**
 * Error classification for Gemini calls.
 *
 * The distinction that matters operationally is RATE_LIMITED vs UPSTREAM:
 * a 429 on the free tier is expected traffic shaping and should be waited out,
 * while a 5xx is a fault and should trip a breaker. Treating them the same
 * either hammers a quota that will not budge or gives up on a transient blip.
 */
export type GeminiErrorClass =
  | 'RATE_LIMITED'
  | 'QUOTA_EXHAUSTED'
  | 'INVALID_REQUEST'
  | 'AUTH'
  | 'UPSTREAM'
  | 'CANCELLED'
  | 'TIMEOUT'
  | 'UNKNOWN';

export class GeminiError extends Error {
  constructor(
    message: string,
    readonly errorClass: GeminiErrorClass,
    /** Server-advised wait before retrying, in ms, when it supplied one. */
    readonly retryAfterMs?: number,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'GeminiError';
  }

  /** Whether retrying this exact request could plausibly succeed. */
  get retryable(): boolean {
    return (
      this.errorClass === 'RATE_LIMITED' ||
      this.errorClass === 'UPSTREAM' ||
      this.errorClass === 'TIMEOUT'
    );
  }
}

/** Raised when the local budget cannot admit a request before its deadline. */
export class GeminiBudgetExhaustedError extends GeminiError {
  constructor(model: string, waitMs: number) {
    super(
      `Local rate budget for ${model} needs ${Math.round(waitMs)}ms, which exceeds the deadline`,
      'RATE_LIMITED',
      waitMs,
    );
    this.name = 'GeminiBudgetExhaustedError';
  }
}

interface ApiErrorShape {
  status?: number;
  code?: number;
  message?: string;
  name?: string;
  error?: { code?: number; status?: string; message?: string; details?: unknown[] };
}

/**
 * Map an SDK/transport error onto our taxonomy.
 *
 * The SDK surfaces failures inconsistently — sometimes a typed error, sometimes
 * a stringified JSON body — so this reads defensively rather than assuming a
 * shape that holds only on the happy path.
 */
export function classifyGeminiError(err: unknown): GeminiError {
  if (err instanceof GeminiError) return err;

  if (isAbortError(err)) {
    return new GeminiError('Gemini call cancelled', 'CANCELLED', undefined, err);
  }

  const shape = coerceShape(err);
  const status = shape.error?.code ?? shape.status ?? shape.code;
  const message =
    shape.error?.message ?? shape.message ?? (err instanceof Error ? err.message : String(err));
  const retryAfterMs = extractRetryDelayMs(shape);

  if (status === 429) {
    // RESOURCE_EXHAUSTED covers both "too fast" and "out of daily quota". Only
    // the latter is worth giving up on, and the status string is the only
    // reliable way to tell them apart.
    const exhausted = /quota|daily limit|per day/i.test(message);
    return new GeminiError(
      message,
      exhausted ? 'QUOTA_EXHAUSTED' : 'RATE_LIMITED',
      retryAfterMs,
      err,
    );
  }
  if (status === 401 || status === 403) {
    return new GeminiError(message, 'AUTH', undefined, err);
  }
  if (status === 400 || status === 404 || status === 422) {
    return new GeminiError(message, 'INVALID_REQUEST', undefined, err);
  }
  if (status !== undefined && status >= 500) {
    return new GeminiError(message, 'UPSTREAM', retryAfterMs, err);
  }
  if (/timed? ?out|deadline/i.test(message)) {
    return new GeminiError(message, 'TIMEOUT', undefined, err);
  }

  return new GeminiError(message, 'UNKNOWN', undefined, err);
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.name === 'GeminiCancelled')
  );
}

function coerceShape(err: unknown): ApiErrorShape {
  if (err && typeof err === 'object') {
    const direct = err as ApiErrorShape;
    // The SDK often throws an Error whose message *is* the JSON error body.
    if (!direct.error && typeof direct.message === 'string') {
      const parsed = tryParseJson(direct.message);
      if (parsed) return { ...direct, ...parsed };
    }
    return direct;
  }
  if (typeof err === 'string') {
    return tryParseJson(err) ?? { message: err };
  }
  return {};
}

function tryParseJson(value: string): ApiErrorShape | null {
  const start = value.indexOf('{');
  if (start === -1) return null;
  try {
    return JSON.parse(value.slice(start)) as ApiErrorShape;
  } catch {
    return null;
  }
}

/**
 * Google returns a `RetryInfo` detail carrying a protobuf duration string
 * (`"17s"`). Honouring it is strictly better than guessing a backoff, because
 * it reflects the actual quota window rather than our model of it.
 */
function extractRetryDelayMs(shape: ApiErrorShape): number | undefined {
  const details = shape.error?.details;
  if (!Array.isArray(details)) return undefined;

  for (const detail of details) {
    if (!detail || typeof detail !== 'object') continue;
    const record = detail as Record<string, unknown>;
    const type = typeof record['@type'] === 'string' ? record['@type'] : '';
    if (!type.includes('RetryInfo')) continue;

    const delay = record['retryDelay'];
    if (typeof delay !== 'string') continue;
    const seconds = Number.parseFloat(delay.replace(/s$/, ''));
    if (Number.isFinite(seconds)) return Math.round(seconds * 1000);
  }
  return undefined;
}
