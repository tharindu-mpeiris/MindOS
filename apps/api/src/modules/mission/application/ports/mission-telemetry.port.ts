/**
 * Read-only projection of real agent activity, used to drive the HUD gauges.
 *
 * This is a port rather than a direct Prisma call so the gauge math stays
 * testable with fixtures, and so the source can later move (a metrics store, a
 * rollup table) without touching the sampler.
 */
export interface AgentActivitySample {
  /** Tool executions started inside the window. */
  toolCallCount: number;
  /** Share of those that succeeded, 0–1. 1 when there were none. */
  toolOkRate: number;
  /** Recent turn durations in ms, oldest first — drives the heartbeat trace. */
  turnLatenciesMs: number[];
}

export const MISSION_TELEMETRY = Symbol('MISSION_TELEMETRY');

export interface MissionTelemetryPort {
  /** Activity for one user over the trailing `windowSec`. */
  sample(userId: string, windowSec: number): Promise<AgentActivitySample>;
}
