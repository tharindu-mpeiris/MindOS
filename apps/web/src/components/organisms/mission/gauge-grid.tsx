import { METRIC_META, type MissionMetricDTO } from '@mindos/shared';
import { GaugeCard } from '@/components/molecules/gauge-card';
import { formatMetric, metricArcValue } from '@/lib/hud-format';
import { METRIC_TONE } from '@/lib/hud-tone';

/**
 * The instrument row.
 *
 * Which gauges appear is decided by `METRIC_META` in the shared contracts, not
 * by this component — adding a metric server-side surfaces it here without a
 * frontend change. HEARTBEAT is deliberately excluded: it is a shape, not a
 * reading, and it already has a home as the trace in the agent identity panel.
 */
const GAUGE_KEYS = [
  'FOCUS_INTENSITY',
  'PATH_CONFIDENCE',
  'TOOL_THROUGHPUT',
] as const;

export function GaugeGrid({ metrics }: { metrics: MissionMetricDTO[] }) {
  const shown = GAUGE_KEYS.map((key) =>
    metrics.find((metric) => metric.key === key),
  ).filter((metric): metric is MissionMetricDTO => metric !== undefined);

  return (
    <div className="grid flex-none grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-2.5">
      {shown.map((metric) => (
        <GaugeCard
          key={metric.key}
          label={METRIC_META[metric.key].label}
          note={METRIC_META[metric.key].note}
          value={metricArcValue(metric)}
          display={formatMetric(metric)}
          tone={METRIC_TONE[metric.key]}
        />
      ))}
    </div>
  );
}
