import { cn } from '@/lib/utils';
import { MetricValue } from '@/components/atoms/metric-value';

/**
 * A specification row: a quiet label on the left, a mono value on the right.
 * Baseline-aligned rather than centered, so a 11.5px label and a 11.5px mono
 * value sit on the same line even though the two faces have different metrics.
 */
export function KeyValueRow({
  label,
  value,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-baseline justify-between gap-2.5', className)}>
      <span className="truncate text-[11.5px] text-hud-dim/55">{label}</span>
      <MetricValue tone="accent" className="flex-none text-hud-strong">
        {value}
      </MetricValue>
    </div>
  );
}
