import { GeminiBudgetExhaustedError } from './errors';
import { RateLimiter } from './rate-limiter';

/** Drives the limiter off a controllable clock — real timers make this flaky. */
function fixedClock(start = 1_700_000_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('RateLimiter', () => {
  it('admits up to the per-minute budget without waiting', async () => {
    const clock = fixedClock();
    const limiter = new RateLimiter({ 'test-model': { rpm: 3, rpd: 100 } }, clock.now);

    await expect(limiter.acquire('test-model')).resolves.toBeUndefined();
    await expect(limiter.acquire('test-model')).resolves.toBeUndefined();
    expect(limiter.snapshot('test-model').minuteRemaining).toBe(1);
  });

  it('rejects rather than queueing past the caller deadline', async () => {
    const clock = fixedClock();
    const limiter = new RateLimiter({ 'test-model': { rpm: 2, rpd: 100 } }, clock.now);

    await limiter.acquire('test-model');
    await limiter.acquire('test-model');

    // Third caller must wait ~30s for a token; a 5s turn budget cannot cover it.
    await expect(
      limiter.acquire('test-model', { deadlineAt: clock.now() + 5_000 }),
    ).rejects.toBeInstanceOf(GeminiBudgetExhaustedError);
  });

  it('returns the reservation when admission is refused', async () => {
    const clock = fixedClock();
    const limiter = new RateLimiter({ 'test-model': { rpm: 1, rpd: 5 } }, clock.now);

    await limiter.acquire('test-model');
    await expect(
      limiter.acquire('test-model', { deadlineAt: clock.now() + 10 }),
    ).rejects.toThrow();

    // The refused call must not have burned a day slot — otherwise a busy
    // minute silently eats the daily quota.
    expect(limiter.snapshot('test-model').dayRemaining).toBe(4);
  });

  it('refills continuously as time passes', async () => {
    const clock = fixedClock();
    const limiter = new RateLimiter({ 'test-model': { rpm: 6, rpd: 100 } }, clock.now);

    for (let i = 0; i < 6; i++) await limiter.acquire('test-model');
    expect(limiter.snapshot('test-model').minuteRemaining).toBe(0);

    clock.advance(30_000); // half a minute → half the budget back
    expect(limiter.snapshot('test-model').minuteRemaining).toBe(3);
  });

  it('treats the daily ceiling as a wall, not a queue', async () => {
    const clock = fixedClock();
    const limiter = new RateLimiter({ 'test-model': { rpm: 60, rpd: 2 } }, clock.now);

    await limiter.acquire('test-model');
    await limiter.acquire('test-model');

    await expect(
      limiter.acquire('test-model', { deadlineAt: clock.now() + 60_000 }),
    ).rejects.toBeInstanceOf(GeminiBudgetExhaustedError);
  });

  it('resets the daily counter on the UTC boundary', async () => {
    const clock = fixedClock();
    const limiter = new RateLimiter({ 'test-model': { rpm: 60, rpd: 1 } }, clock.now);

    await limiter.acquire('test-model');
    expect(limiter.snapshot('test-model').dayRemaining).toBe(0);

    clock.advance(86_400_000);
    expect(limiter.snapshot('test-model').dayRemaining).toBe(1);
  });

  it('drains local capacity when the server reports a 429', async () => {
    const clock = fixedClock();
    const limiter = new RateLimiter({ 'test-model': { rpm: 60, rpd: 100 } }, clock.now);

    limiter.penalize('test-model', 20_000);

    // Capacity existed locally, but the server said no — the next caller must
    // wait it out rather than being admitted straight into another 429.
    await expect(
      limiter.acquire('test-model', { deadlineAt: clock.now() + 1_000 }),
    ).rejects.toBeInstanceOf(GeminiBudgetExhaustedError);
  });
});
