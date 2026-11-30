import { toolCircuitState } from '../../../core/telemetry/metrics';

export type CircuitState = 'CLOSED' | 'HALF_OPEN' | 'OPEN';

const STATE_VALUE: Record<CircuitState, number> = {
  CLOSED: 0,
  HALF_OPEN: 1,
  OPEN: 2,
};

export interface BreakerConfig {
  /** Failures within `windowMs` that trip the breaker. */
  threshold: number;
  windowMs: number;
  /** How long to stay open before allowing a probe. */
  resetMs: number;
}

const DEFAULT_CONFIG: BreakerConfig = {
  threshold: 5,
  windowMs: 30_000,
  resetMs: 60_000,
};

interface BreakerEntry {
  state: CircuitState;
  failures: number[]; // failure timestamps within the window
  openedAt?: number;
}

export class CircuitOpenError extends Error {
  constructor(readonly key: string) {
    super(`Circuit open for "${key}"`);
    this.name = 'CircuitOpenError';
  }
}

/**
 * Per-tool circuit breakers.
 *
 * The important consequence is upstream of this class: a tool whose breaker is
 * open is removed from the schema handed to the model entirely
 * (see ToolRegistry.resolve). The model then produces a graceful "I can't reach
 * the calendar right now" instead of five failed attempts in a row.
 */
export class CircuitBreakerRegistry {
  private readonly entries = new Map<string, BreakerEntry>();

  constructor(private readonly config: BreakerConfig = DEFAULT_CONFIG) {}

  state(key: string): CircuitState {
    const entry = this.entries.get(key);
    if (!entry) return 'CLOSED';

    if (
      entry.state === 'OPEN' &&
      entry.openedAt !== undefined &&
      Date.now() - entry.openedAt >= this.config.resetMs
    ) {
      // Cool-down elapsed — allow a single probe through.
      entry.state = 'HALF_OPEN';
      this.publish(key, entry.state);
    }
    return entry.state;
  }

  isClosed(key: string): boolean {
    return this.state(key) !== 'OPEN';
  }

  /** Run `fn` under the breaker, recording success/failure. */
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (this.state(key) === 'OPEN') throw new CircuitOpenError(key);

    try {
      const result = await fn();
      this.onSuccess(key);
      return result;
    } catch (err) {
      this.onFailure(key);
      throw err;
    }
  }

  onSuccess(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    // One success closes a half-open circuit and clears the window.
    entry.state = 'CLOSED';
    entry.failures = [];
    entry.openedAt = undefined;
    this.publish(key, entry.state);
  }

  onFailure(key: string): void {
    const now = Date.now();
    const entry = this.entries.get(key) ?? { state: 'CLOSED', failures: [] };

    entry.failures = entry.failures.filter(
      (t) => now - t < this.config.windowMs,
    );
    entry.failures.push(now);

    // A failed probe in HALF_OPEN re-opens immediately, without waiting for
    // the threshold — the upstream is evidently still unhealthy.
    if (
      entry.state === 'HALF_OPEN' ||
      entry.failures.length >= this.config.threshold
    ) {
      entry.state = 'OPEN';
      entry.openedAt = now;
    }

    this.entries.set(key, entry);
    this.publish(key, entry.state);
  }

  /** Test seam — reset all breakers. */
  reset(): void {
    this.entries.clear();
  }

  private publish(key: string, state: CircuitState): void {
    toolCircuitState.set({ tool: key }, STATE_VALUE[state]);
  }
}
