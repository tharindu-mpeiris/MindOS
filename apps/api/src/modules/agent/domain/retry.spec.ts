import {
  DEFAULT_RETRY,
  NO_RETRY,
  backoffDelay,
  classifyError,
  isRetryable,
  withRetry,
  withTimeout,
} from './retry';

describe('classifyError', () => {
  it.each([
    [429, 'RATE_LIMIT'],
    [500, 'UPSTREAM_5XX'],
    [503, 'UPSTREAM_5XX'],
    [404, 'NOT_FOUND'],
    [403, 'FORBIDDEN'],
    [409, 'CONFLICT'],
    [400, 'INVALID_ARGS'],
  ])('maps status %i to %s', (status, expected) => {
    const err = Object.assign(new Error('boom'), { status });
    expect(classifyError(err)).toBe(expected);
  });

  describe('GeminiError', () => {
    /** Shaped like `packages/gemini`'s GeminiError: `errorClass`, no `status`. */
    const geminiError = (errorClass: string) =>
      Object.assign(new Error('from gemini'), {
        name: 'GeminiError',
        errorClass,
      });

    it.each([
      ['RATE_LIMITED', 'RATE_LIMIT'],
      ['QUOTA_EXHAUSTED', 'QUOTA_EXHAUSTED'],
      ['INVALID_REQUEST', 'INVALID_ARGS'],
      ['AUTH', 'FORBIDDEN'],
      ['UPSTREAM', 'UPSTREAM_5XX'],
      ['CANCELLED', 'CANCELLED'],
      ['TIMEOUT', 'TIMEOUT'],
    ])('maps errorClass %s to %s', (geminiClass, expected) => {
      expect(classifyError(geminiError(geminiClass))).toBe(expected);
    });

    it('makes a model rate-limit retryable', () => {
      // The regression this guards: a GeminiError carries `errorClass`, not
      // `status`, so it fell through to UNKNOWN — which is not retryable. On a
      // free tier, where 429 is routine, that turned every throttle into a
      // failed turn.
      const cls = classifyError(geminiError('RATE_LIMITED'));
      expect(cls).not.toBe('UNKNOWN');
      expect(isRetryable(cls)).toBe(true);
    });

    it('still refuses to retry an exhausted quota', () => {
      expect(isRetryable(classifyError(geminiError('QUOTA_EXHAUSTED')))).toBe(
        false,
      );
    });

    it('falls back to UNKNOWN for an errorClass it does not recognise', () => {
      expect(classifyError(geminiError('SOMETHING_NEW'))).toBe('UNKNOWN');
    });
  });

  it('distinguishes quota exhaustion from throttling', () => {
    // Both are 429, but only one is transient. Retrying an out-of-credit
    // account burns the turn deadline and delays the error the operator
    // needs to see.
    const throttled = Object.assign(new Error('slow down'), { status: 429 });
    const outOfCredit = Object.assign(new Error('quota'), {
      status: 429,
      error: { code: 'insufficient_quota' },
    });

    expect(classifyError(throttled)).toBe('RATE_LIMIT');
    expect(classifyError(outOfCredit)).toBe('QUOTA_EXHAUSTED');
    expect(isRetryable('RATE_LIMIT')).toBe(true);
    expect(isRetryable('QUOTA_EXHAUSTED')).toBe(false);
  });

  it('does not retry an out-of-credit account', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw Object.assign(new Error('quota'), {
            status: 429,
            error: { code: 'insufficient_quota' },
          });
        },
        { policy: { ...DEFAULT_RETRY, baseDelayMs: 1, maxDelayMs: 2 } },
      ),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });

  it('detects aborts', () => {
    const err = new Error('The operation was aborted');
    err.name = 'AbortError';
    expect(classifyError(err)).toBe('CANCELLED');
  });

  it('detects timeouts', () => {
    const err = new Error('nope');
    err.name = 'TimeoutError';
    expect(classifyError(err)).toBe('TIMEOUT');
  });

  it('treats connection refusal as a network error', () => {
    expect(classifyError(new Error('connect ECONNREFUSED'))).toBe('NETWORK');
  });
});

describe('isRetryable', () => {
  it('allows transient classes', () => {
    expect(isRetryable('TIMEOUT')).toBe(true);
    expect(isRetryable('RATE_LIMIT')).toBe(true);
  });

  it('refuses client errors — retrying them just wastes the budget', () => {
    expect(isRetryable('INVALID_ARGS')).toBe(false);
    expect(isRetryable('NOT_FOUND')).toBe(false);
    expect(isRetryable('FORBIDDEN')).toBe(false);
  });
});

describe('backoffDelay', () => {
  it('grows exponentially and stays within the cap', () => {
    for (let attempt = 1; attempt <= 6; attempt++) {
      const d = backoffDelay(attempt, DEFAULT_RETRY);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(DEFAULT_RETRY.maxDelayMs);
    }
  });

  it('uses full jitter so retries do not synchronize', () => {
    // Synchronized retries after a rate-limit event turn a brief throttle into
    // an outage, so the delay must be spread, not deterministic.
    const samples = new Set(
      Array.from({ length: 40 }, () => backoffDelay(3, DEFAULT_RETRY)),
    );
    expect(samples.size).toBeGreaterThan(30);
  });
});

describe('withRetry', () => {
  it('retries a transient failure then succeeds', async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw Object.assign(new Error('flaky'), { status: 503 });
        return 'ok';
      },
      { policy: { ...DEFAULT_RETRY, baseDelayMs: 1, maxDelayMs: 2 } },
    );
    expect(result).toBe('ok');
    expect(calls).toBe(3);
  });

  it('does not retry a non-retryable class', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw Object.assign(new Error('bad input'), { status: 400 });
        },
        { policy: { ...DEFAULT_RETRY, baseDelayMs: 1 } },
      ),
    ).rejects.toThrow('bad input');
    expect(calls).toBe(1);
  });

  it('honours NO_RETRY for non-idempotent work', async () => {
    // Two support tickets from one utterance is a real incident.
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw Object.assign(new Error('upstream down'), { status: 503 });
        },
        { policy: NO_RETRY },
      ),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });

  it('stops retrying once the turn deadline has passed', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw Object.assign(new Error('slow'), { status: 503 });
        },
        {
          policy: { ...DEFAULT_RETRY, baseDelayMs: 50, maxDelayMs: 50 },
          // Already in the past, so the check holds regardless of how small
          // the jittered delay happens to be. A deadline in the near future
          // makes this test depend on Math.random().
          deadlineAt: Date.now() - 1,
        },
      ),
    ).rejects.toThrow();
    // A correct answer that arrives after the user gave up is not useful.
    expect(calls).toBe(1);
  });

  it('still retries while the deadline is comfortably ahead', async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        if (calls < 2) throw Object.assign(new Error('flaky'), { status: 503 });
        return 'ok';
      },
      {
        policy: { ...DEFAULT_RETRY, baseDelayMs: 1, maxDelayMs: 2 },
        deadlineAt: Date.now() + 60_000,
      },
    );
    expect(result).toBe('ok');
    expect(calls).toBe(2);
  });

  it('aborts immediately on signal', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(
      withRetry(async () => 'never', {
        policy: DEFAULT_RETRY,
        signal: ac.signal,
      }),
    ).rejects.toThrow(/abort/i);
  });
});

describe('withTimeout', () => {
  it('resolves within the deadline', async () => {
    await expect(withTimeout(Promise.resolve(42), 500)).resolves.toBe(42);
  });

  it('rejects with TimeoutError past the deadline', async () => {
    const slow = new Promise((r) => setTimeout(r, 200));
    await expect(withTimeout(slow, 20)).rejects.toThrow(/timed out/i);
  });

  it('rejects as soon as the signal aborts', async () => {
    const ac = new AbortController();
    const slow = new Promise((r) => setTimeout(r, 500));
    setTimeout(() => ac.abort(), 10);
    await expect(withTimeout(slow, 5_000, ac.signal)).rejects.toThrow(/abort/i);
  });
});
