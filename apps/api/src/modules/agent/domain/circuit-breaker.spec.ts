import { CircuitBreakerRegistry, CircuitOpenError } from './circuit-breaker';

const CONFIG = { threshold: 3, windowMs: 1_000, resetMs: 50 };

describe('CircuitBreakerRegistry', () => {
  let breakers: CircuitBreakerRegistry;

  beforeEach(() => {
    breakers = new CircuitBreakerRegistry(CONFIG);
  });

  it('starts closed', () => {
    expect(breakers.state('search')).toBe('CLOSED');
    expect(breakers.isClosed('search')).toBe(true);
  });

  it('opens after the failure threshold', () => {
    for (let i = 0; i < CONFIG.threshold; i++) breakers.onFailure('search');
    expect(breakers.state('search')).toBe('OPEN');
    expect(breakers.isClosed('search')).toBe(false);
  });

  it('rejects calls while open instead of hammering the upstream', async () => {
    for (let i = 0; i < CONFIG.threshold; i++) breakers.onFailure('search');
    await expect(breakers.run('search', async () => 'x')).rejects.toThrow(
      CircuitOpenError,
    );
  });

  it('half-opens after the cool-down and closes on a successful probe', async () => {
    for (let i = 0; i < CONFIG.threshold; i++) breakers.onFailure('search');
    expect(breakers.state('search')).toBe('OPEN');

    await new Promise((r) => setTimeout(r, CONFIG.resetMs + 10));
    expect(breakers.state('search')).toBe('HALF_OPEN');

    await expect(breakers.run('search', async () => 'ok')).resolves.toBe('ok');
    expect(breakers.state('search')).toBe('CLOSED');
  });

  it('re-opens immediately when the probe fails', async () => {
    for (let i = 0; i < CONFIG.threshold; i++) breakers.onFailure('search');
    await new Promise((r) => setTimeout(r, CONFIG.resetMs + 10));
    expect(breakers.state('search')).toBe('HALF_OPEN');

    // One failed probe means the upstream is still unhealthy — don't wait for
    // the threshold again.
    await expect(
      breakers.run('search', async () => {
        throw new Error('still down');
      }),
    ).rejects.toThrow('still down');
    expect(breakers.state('search')).toBe('OPEN');
  });

  it('ages failures out of the window', () => {
    const shortWindow = new CircuitBreakerRegistry({
      threshold: 3,
      windowMs: 30,
      resetMs: 1_000,
    });
    shortWindow.onFailure('flaky');
    shortWindow.onFailure('flaky');

    return new Promise<void>((resolve) => {
      setTimeout(() => {
        // Two old failures plus one new must not trip a threshold of three.
        shortWindow.onFailure('flaky');
        expect(shortWindow.state('flaky')).toBe('CLOSED');
        resolve();
      }, 50);
    });
  });

  it('isolates tools from each other', () => {
    for (let i = 0; i < CONFIG.threshold; i++) breakers.onFailure('calendar');
    expect(breakers.state('calendar')).toBe('OPEN');
    expect(breakers.state('search')).toBe('CLOSED');
  });
});
