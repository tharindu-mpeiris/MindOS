import { cn } from '@/lib/utils';
import { MetricValue } from '@/components/atoms/metric-value';
import { MicroLabel } from '@/components/atoms/micro-label';
import type { Tone } from '@/lib/hud-tone';

/**
 * A header statistic: micro-caption over a mono value.
 *
 * Right-aligned with a hairline on the left, so several of them read as a strip
 * of instruments rather than a sentence. `align` flips it for the rare
 * left-hand placement.
 */
export function StatReadout({
  label,
  value,
  tone = 'accent',
  divider = true,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  tone?: Tone;
  divider?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-none flex-col items-end gap-0.5 px-3',
        divider && 'border-l border-hud-line/15',
        className,
      )}
    >
      <MicroLabel size="sm" className="text-hud-label/45">
        {label}
      </MicroLabel>
      <MetricValue tone={tone} size="lg">
        {value}
      </MetricValue>
    </div>
  );
}
