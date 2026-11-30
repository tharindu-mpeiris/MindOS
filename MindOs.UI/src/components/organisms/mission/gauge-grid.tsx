import { HudPanel } from '@/components/molecules/hud-panel';
import { GaugeCard } from '@/components/molecules/gauge-card';
import { METRIC_TONE } from '@/features/mission/mission-tone';
import { METRIC_META, type MissionMetric } from '@/features/mission/types';

/** Gauges whose value is already a percentage, so the dial can show it directly. */
const PERCENTAGE_METRICS = new Set(['FOCUS_INTENSITY', 'PATH_CONFIDENCE']);

/**
 * The instrument row.
 *
 * Every gauge renders whether or not it has been sampled — the server sends all
 * four for exactly this reason, so the row cannot reflow mid-mission when a
 * quiet metric takes its first reading.
 */
export function GaugeGrid({ metrics }: { metrics: readonly MissionMetric[] }) {
  return (
    <HudPanel label="Instruments" contentClassName="grid gap-3 sm:grid-cols-2">
      {metrics.map((metric) => {
        const meta = METRIC_META[metric.key];

        return (
          <GaugeCard
            key={metric.key}
            label={meta.label}
            value={metric.value}
            unit={meta.unit}
            note={meta.note}
            history={metric.history}
            tone={METRIC_TONE[metric.key]}
            isPercentage={PERCENTAGE_METRICS.has(metric.key)}
          />
        );
      })}
    </HudPanel>
  );
}
