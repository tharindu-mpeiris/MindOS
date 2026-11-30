import { clamp } from './mission-phase.machine';

/**
 * Gauge math — pure, so the numbers on the HUD are testable without a database.
 *
 * The design these gauges came from generated them with `Math.random()`. Here
 * every one is projected from work the system actually did: rows in
 * `tool_executions` and `agent_turns`, plus the mission's own objective and
 * signal state. Nothing in this file invents a value; when there is no data the
 * answer is a defensible zero rather than a plausible-looking number.
 */

/** Tool calls per second over a trailing window. */
export function throughputPerSec(callCount: number, windowSec: number): number {
  if (windowSec <= 0 || callCount <= 0) return 0;
  return round1(callCount / windowSec);
}

/**
 * Confidence that the mission is on a productive path, 0–100.
 *
 * Weighted 70/30 between objective completion and tool reliability: progress
 * dominates, but a phase advancing on a stream of failing tool calls should not
 * report the same confidence as one advancing cleanly.
 */
export function pathConfidencePct(
  objectivesDone: number,
  objectivesTotal: number,
  toolOkRate: number,
): number {
  if (objectivesTotal <= 0) return 0;
  const completion = clamp(objectivesDone / objectivesTotal, 0, 1);
  const reliability = clamp(toolOkRate, 0, 1);
  return Math.round(clamp(completion * 70 + reliability * 30, 0, 100));
}

export interface FocusInputs {
  /** The mission's configured lock strength, 0–100. */
  lockPct: number;
  suppressedSignals: number;
  suppressibleSignals: number;
  /** Objectives currently RUNNING across the whole mission. */
  runningObjectives: number;
}

/**
 * Focus intensity, 0–100.
 *
 * Two things erode it: context that should have been suppressed but was not,
 * and attention split across more than one running objective. The second is the
 * whole point of the "single objective" posture — two concurrent objectives
 * halve the reading, three cut it to a third.
 */
export function focusIntensityPct({
  lockPct,
  suppressedSignals,
  suppressibleSignals,
  runningObjectives,
}: FocusInputs): number {
  const suppression =
    suppressibleSignals > 0
      ? clamp(suppressedSignals / suppressibleSignals, 0, 1)
      : 1;
  const singularity = runningObjectives > 1 ? 1 / runningObjectives : 1;
  return Math.round(clamp(lockPct, 0, 100) * suppression * singularity);
}

/** Latency at or below this reads as a full-height heartbeat bar. */
const FAST_TURN_MS = 400;
/** Latency at or above this reads as a floor-height bar. */
const SLOW_TURN_MS = 8_000;

/**
 * Turn latencies mapped to a 0–100 band, newest last.
 *
 * Inverted, so a healthy fast-responding agent produces a tall trace. The
 * mapping is linear over the FAST..SLOW range; a log curve would spread the
 * fast end better but this is a glanceable pulse, not a latency histogram —
 * `TurnMetric` already holds the real percentiles.
 */
export function heartbeatBand(latenciesMs: number[]): number[] {
  const span = SLOW_TURN_MS - FAST_TURN_MS;
  return latenciesMs.map((ms) => {
    const bounded = clamp(ms, FAST_TURN_MS, SLOW_TURN_MS);
    return Math.round(100 - ((bounded - FAST_TURN_MS) / span) * 100);
  });
}

/**
 * Share of a search space still considered relevant, 0–100.
 *
 * Reported rather than derived from confidence: a mission can be highly
 * confident precisely *because* it pruned almost everything, so collapsing the
 * two would hide the signal the panel exists to show.
 */
export function relevantPct(relevantNodes: number, totalNodes: number): number {
  if (totalNodes <= 0) return 0;
  return round1((relevantNodes / totalNodes) * 100);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
