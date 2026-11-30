import { METRIC_META, type MissionMetricDTO } from '@mindos/shared';

/**
 * Display formatting for HUD telemetry.
 *
 * Kept out of the components so a gauge, a header stat, and a tooltip showing
 * the same metric can never format it three different ways.
 */

/** `HH:MM:SS`, counting past 24h rather than wrapping — this is an elapsed time. */
export function formatUptime(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':');
}

/**
 * A metric's value with its unit.
 *
 * Percentages are rounded — a focus reading of "83.7%" implies a precision the
 * projection does not have — while throughput keeps one decimal, because the
 * difference between 0.4 and 1.2 calls per second is the whole signal.
 */
export function formatMetric(metric: MissionMetricDTO): string {
  const { unit } = METRIC_META[metric.key];
  if (unit === '%') return `${Math.round(metric.value)}%`;
  if (unit === '/s') return `${metric.value.toFixed(1)}/s`;
  return String(Math.round(metric.value));
}

/**
 * The 0–100 figure a gauge arc should sweep.
 *
 * Percent metrics map directly. Throughput has no natural ceiling, so it is
 * scaled against a reference rate — without that the arc would sit at 2% all
 * day and read as broken.
 */
export function metricArcValue(metric: MissionMetricDTO): number {
  if (METRIC_META[metric.key].unit === '%') return metric.value;
  /** Calls per second that fills the arc. Above this the gauge simply pegs. */
  const REFERENCE_RATE = 10;
  return Math.min(100, (metric.value / REFERENCE_RATE) * 100);
}
