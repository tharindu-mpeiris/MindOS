/**
 * Error classification and retry policy.
 *
 * The rule that matters most: never retry a non-idempotent WRITE/EXTERNAL tool
 * without an idempotency key. Two support tickets from one utterance is a real
 * incident, not a nuisance.
 */
export type ErrorClass =
  // Retryable
  | 'TIMEOUT'
  | 'RATE_LIMIT'
  | 'UPSTREAM_5XX'
  | 'NETWORK'
  // Not retryable
  | 'INVALID_ARGS'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'CANCELLED'
  /** Billing/quota exhausted. A 429, but permanent — never retry it. */
  | 'QUOTA_EXHAUSTED'
  | 'UNKNOWN';

const RETRYABLE: ReadonlySet<ErrorClass> = new Set<ErrorClass>([
  'TIMEOUT',
  'RATE_LIMIT',
  'UPSTREAM_5XX',
  'NETWORK',
]);

export function isRetryable(cls: ErrorClass): boolean {
  return RETRYABLE.has(cls);
}

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  retryOn: readonly ErrorClass[];
}

export const DEFAULT_RETRY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 250,
  maxDelayMs: 4_000,
  retryOn: ['TIMEOUT', 'RATE_LIMIT', 'UPSTREAM_5XX', 'NETWORK'],
};

/** Writes get one attempt unless the caller supplies an idempotency key. */
export const NO_RETRY: RetryPolicy = {
  maxAttempts: 1,
  baseDelayMs: 0,
  maxDelayMs: 0,
  retryOn: [],
};

/** Map an arbitrary thrown value onto a class the runtime can reason about. */
/**
 * Gemini's taxonomy mapped onto the runtime's.
 *
 * `packages/gemini` already classifies its own failures precisely — including
 * reading Google's `RetryInfo` and telling "too fast" apart from "out of daily
 * quota" — so re-deriving that here from a status code would be both duplicate
 * and worse.
 */
const GEMINI_ERROR_CLASS: Record<string, ErrorClass> = {
  RATE_LIMITED: 'RATE_LIMIT',
  QUOTA_EXHAUSTED: 'QUOTA_EXHAUSTED',
  INVALID_REQUEST: 'INVALID_ARGS',
  AUTH: 'FORBIDDEN',
  UPSTREAM: 'UPSTREAM_5XX',
  CANCELLED: 'CANCELLED',
  TIMEOUT: 'TIMEOUT',
  UNKNOWN: 'UNKNOWN',
};

export function classifyError(err: unknown): ErrorClass {
  if (err instanceof Error) {
    if (err.name === 'AbortError') return 'CANCELLED';
    if (err.name === 'TimeoutError') return 'TIMEOUT';

    // A GeminiError carries `errorClass`, not `status`, so it used to fall
    // through every branch below and land on UNKNOWN — which is not retryable.
    // The effect was that *every* model rate-limit was recorded as an unknown
    // failure and never retried, on a free tier where 429 is routine.
    //
    // Matched structurally rather than with `instanceof`: a monorepo can end up
    // with two copies of the class, and a missed match would silently restore
    // the bug this replaces.
    const geminiClass = (err as { errorClass?: unknown }).errorClass;
    if (typeof geminiClass === 'string' && geminiClass in GEMINI_ERROR_CLASS) {
      return GEMINI_ERROR_CLASS[geminiClass] ?? 'UNKNOWN';
    }

    const msg = err.message.toLowerCase();
    if (msg.includes('aborted')) return 'CANCELLED';
    if (msg.includes('timeout') || msg.includes('etimedout')) return 'TIMEOUT';
    if (msg.includes('econnrefused') || msg.includes('enotfound')) {
      return 'NETWORK';
    }

    // SDK and fetch-style errors both expose a numeric status.
    const status = (err as { status?: number }).status;
    if (typeof status === 'number') {
      if (status === 429) {
        // Not every 429 is throttling. `insufficient_quota` means the account
        // is out of credit — it will still be out of credit on the third
        // attempt, so retrying only burns the turn deadline and delays the
        // error the operator needs to see.
        const code = (err as { error?: { code?: string } }).error?.code;
        return code === 'insufficient_quota' ? 'QUOTA_EXHAUSTED' : 'RATE_LIMIT';
      }
      if (status >= 500) return 'UPSTREAM_5XX';
      if (status === 404) return 'NOT_FOUND';
      if (status === 403 || status === 401) return 'FORBIDDEN';
      if (status === 409) return 'CONFLICT';
      if (status >= 400) return 'INVALID_ARGS';
    }
  }
  return 'UNKNOWN';
}

/**
 * Exponential backoff with full jitter.
 *
 * Full jitter (not "base + random") matters after a rate-limit event:
 * synchronized retries are how a brief throttle becomes an outage.
 */
export function backoffDelay(attempt: number, policy: RetryPolicy): number {
  const exponential = Math.min(
    policy.maxDelayMs,
    policy.baseDelayMs * 2 ** (attempt - 1),
  );
  return Math.random() * exponential;
}

export interface RetryOptions {
  policy: RetryPolicy;
  signal?: AbortSignal;
  /** Absolute wall-clock deadline for the turn; retries stop once passed. */
  deadlineAt?: number;
  onRetry?: (attempt: number, cls: ErrorClass, delayMs: number) => void;
}

/**
 * Run `fn` under a retry policy.
 *
 * Retries are bounded by the turn deadline as well as attempt count — a turn
 * has a wall-clock budget, and burning it on retries produces a technically
 * correct answer that arrives long after the user gave up.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: RetryOptions,
): Promise<T> {
  const { policy, signal, deadlineAt, onRetry } = opts;
  let lastError: unknown;

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const cls = classifyError(err);

      const isLast = attempt === policy.maxAttempts;
      const allowed = policy.retryOn.includes(cls);
      if (isLast || !allowed || cls === 'CANCELLED') throw err;

      const delay = backoffDelay(attempt, policy);
      if (deadlineAt && Date.now() + delay >= deadlineAt) throw err;

      onRetry?.(attempt, cls, delay);
      await sleep(delay, signal);
    }
  }

  throw lastError;
}

/** Reject `promise` after `ms`, or as soon as `signal` aborts. */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const e = new Error(`Timed out after ${ms}ms`);
      e.name = 'TimeoutError';
      reject(e);
    }, ms);

    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (v) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}
