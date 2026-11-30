import { GeminiBudgetExhaustedError } from './errors';
import { budgetFor, type ModelBudget } from './models';

/**
 * Client-side request budget for the Gemini free tier.
 *
 * The free tier enforces requests-per-minute and requests-per-day server-side
 * across every process sharing an API key. Discovering that ceiling as a 429
 * mid-utterance is the worst case for a voice product: the turn stalls, the
 * user hears silence, and the retry burns another request against the same
 * exhausted window.
 *
 * So we model the budget locally and queue *before* dialling out. A caller
 * that cannot be admitted before its deadline is told immediately, which lets
 * the turn degrade (drop retrieval, skip extraction) instead of stalling.
 *
 * Minute capacity is a token bucket — it refills continuously, so a burst of
 * three turns in five seconds is fine as long as the average holds. Daily
 * capacity is a hard counter on a UTC window, because that is how the quota
 * actually resets.
 *
 * This is a per-process view. It is intentionally conservative rather than
 * distributed: coordinating buckets through Redis would put a network
 * round-trip in front of every model call, which costs more latency than the
 * occasional 429 it would prevent. `RATE_LIMITED` handling in the client is
 * the backstop for the residual case.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    /** Overrides per model; anything absent falls back to the published free-tier numbers. */
    private readonly overrides: Readonly<Record<string, Partial<ModelBudget>>> = {},
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Wait until a request against `model` may proceed.
   *
   * Rejects rather than waiting when admission would land past `deadlineAt`,
   * so a caller with a turn budget never blocks past it.
   */
  async acquire(
    model: string,
    opts: { deadlineAt?: number; signal?: AbortSignal } = {},
  ): Promise<void> {
    const bucket = this.bucketFor(model);
    const waitMs = bucket.reserve(this.now());

    if (waitMs <= 0) return;

    if (opts.deadlineAt !== undefined && this.now() + waitMs > opts.deadlineAt) {
      bucket.release();
      throw new GeminiBudgetExhaustedError(model, waitMs);
    }

    await sleep(waitMs, opts.signal);
  }

  /**
   * Fold a server 429 back into local state.
   *
   * Without this the local model stays optimistic while the server is already
   * refusing, and every subsequent caller is admitted straight into another
   * 429. Draining the bucket makes the next callers queue locally instead.
   */
  penalize(model: string, retryAfterMs: number): void {
    this.bucketFor(model).drainUntil(this.now() + retryAfterMs);
  }

  /** Remaining capacity, for metrics and for degradation decisions. */
  snapshot(model: string): { minuteRemaining: number; dayRemaining: number } {
    return this.bucketFor(model).snapshot(this.now());
  }

  private bucketFor(model: string): Bucket {
    let bucket = this.buckets.get(model);
    if (!bucket) {
      const base = budgetFor(model);
      const override = this.overrides[model] ?? {};
      bucket = new Bucket(
        { rpm: override.rpm ?? base.rpm, rpd: override.rpd ?? base.rpd },
        this.now(),
      );
      this.buckets.set(model, bucket);
    }
    return bucket;
  }
}

class Bucket {
  private tokens: number;
  private lastRefill: number;
  private dayCount = 0;
  private dayStart: number;
  /** Set by `penalize` — no admission before this instant regardless of tokens. */
  private blockedUntil = 0;

  constructor(
    private readonly budget: ModelBudget,
    now: number,
  ) {
    this.tokens = budget.rpm;
    this.lastRefill = now;
    this.dayStart = startOfUtcDay(now);
  }

  /**
   * Take one token, returning how long the caller must wait first.
   *
   * The token is consumed either way: the caller is *queued*, not rejected, so
   * concurrent callers stack up behind each other rather than all computing the
   * same "wait 200ms" and then firing simultaneously.
   */
  reserve(now: number): number {
    this.refill(now);

    if (this.dayCount >= this.budget.rpd) {
      // Daily quota is a wall, not a queue. Report the full wait to the reset
      // so the caller fails fast rather than sleeping for hours.
      return startOfUtcDay(now) + DAY_MS - now;
    }

    this.dayCount++;
    this.tokens--;

    const perTokenMs = 60_000 / this.budget.rpm;
    // A negative balance means N callers are already queued ahead of this one.
    const queueWait = this.tokens < 0 ? -this.tokens * perTokenMs : 0;
    const penaltyWait = Math.max(0, this.blockedUntil - now);

    return Math.max(queueWait, penaltyWait);
  }

  /** Hand back a reservation the caller decided not to use. */
  release(): void {
    this.tokens++;
    this.dayCount = Math.max(0, this.dayCount - 1);
  }

  drainUntil(until: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, until);
    this.tokens = Math.min(this.tokens, 0);
  }

  snapshot(now: number): { minuteRemaining: number; dayRemaining: number } {
    this.refill(now);
    return {
      minuteRemaining: Math.max(0, Math.floor(this.tokens)),
      dayRemaining: Math.max(0, this.budget.rpd - this.dayCount),
    };
  }

  private refill(now: number): void {
    const elapsed = now - this.lastRefill;
    if (elapsed > 0) {
      const refilled = (elapsed / 60_000) * this.budget.rpm;
      this.tokens = Math.min(this.budget.rpm, this.tokens + refilled);
      this.lastRefill = now;
    }

    const today = startOfUtcDay(now);
    if (today !== this.dayStart) {
      this.dayStart = today;
      this.dayCount = 0;
    }
  }
}

const DAY_MS = 86_400_000;

function startOfUtcDay(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}
