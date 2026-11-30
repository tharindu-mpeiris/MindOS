import { MicroLabel } from '@/components/atoms/micro-label';
import { RadialGauge } from '@/components/atoms/radial-gauge';
import { Sparkline } from '@/components/atoms/sparkline';
import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * One instrument in the gauge row: dial, value, caption and trailing window.
 *
 * Percentage metrics drive the dial directly. A metric with no percentage
 * meaning — throughput, latency band — gets a dial scaled against its own
 * recent peak instead, so it still reads as movement rather than sitting at a
 * value the dial cannot interpret.
 */
export function GaugeCard({
  label,
  value,
  unit,
  note,
  history,
  tone = 'accent',
  /** Whether the value is a percentage, which the dial can show directly. */
  isPercentage,
}: {
  label: string;
  value: number;
  unit: string;
  note: string;
  history: readonly number[];
  tone?: Tone;
  isPercentage: boolean;
}) {
  const classes = toneClasses(tone);
  const peak = history.length > 0 ? Math.max(...history, value) : value;

  const dialPercent = isPercentage
    ? value
    : peak === 0
      ? 0
      : (value / peak) * 100;

  return (
    <article className="relative flex items-center gap-4 rounded-lg border border-hud-line/15 bg-white/[0.02] p-4">
      <div className="relative flex items-center justify-center">
        <RadialGauge percent={dialPercent} tone={tone} size={64} />

        {/* Centred over the dial, so the number reads as the instrument's
            own value rather than a caption beside it. */}
        <span
          className={cn(
            'absolute font-mono text-[13px] font-semibold tabular-nums',
            classes.text,
          )}
        >
          {formatValue(value)}
          <span className="text-[9px] opacity-70">{unit}</span>
        </span>
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <MicroLabel as="div">{label}</MicroLabel>
        <Sparkline points={history} tone={tone} />
        <p className="truncate text-[10px] leading-none text-hud-text/45">{note}</p>
      </div>
    </article>
  );
}

/**
 * Formats a reading for the dial.
 *
 * Whole numbers for anything above ten — a gauge ticking through 61.4, 61.7 is
 * noise at this size — and one decimal below, where the fraction is the only
 * thing moving.
 */
function formatValue(value: number): string {
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1);
}
