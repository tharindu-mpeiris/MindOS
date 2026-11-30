import { cn } from '@/lib/utils';
import { toneColor, type Tone } from '@/lib/hud-tone';

export type BarMeterVariant = 'sparkline' | 'segments' | 'levels';

/**
 * Convert a single percentage into lit/unlit segments.
 *
 * Exported so the conversion is named rather than inlined at the call site —
 * `segmentValues(focus, 14)` says what it does; a `.map()` with an index
 * comparison does not.
 */
export function segmentValues(pct: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) =>
    (i / count) * 100 < pct ? 100 : 0,
  );
}

/**
 * Every bar chart in the HUD.
 *
 * The source design drew three of these with separately hand-written inline
 * styles: the agent heartbeat, the focus-level segments, and the robot's voice
 * levels. They differ only in bar width and how a value maps to height, so they
 * are one component with a `variant`:
 *
 *  - `sparkline` — bars share the width, height is the value. The heartbeat.
 *  - `segments`  — fixed count, each bar lit or unlit. The focus meter.
 *  - `levels`    — narrow fixed-width bars. The voice trace.
 *
 * Values are always 0–100 regardless of variant, so a caller never has to know
 * the track's pixel height.
 */
export function BarMeter({
  values,
  variant = 'sparkline',
  tone = 'accent',
  /** Track height in px. Bars are sized as a percentage of it. */
  height = 34,
  /** Accessible summary. Without it the meter is decorative and hidden. */
  label,
  className,
}: {
  values: number[];
  variant?: BarMeterVariant;
  tone?: Tone;
  height?: number;
  label?: string;
  className?: string;
}) {
  const lit = toneColor(tone, 1);
  const unlit = toneColor('idle', 0.14);

  return (
    <div
      className={cn(
        'flex items-end',
        variant === 'segments' ? 'gap-[1.5px]' : 'gap-[2px]',
        className,
      )}
      style={{ height }}
      {...(label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': true })}
    >
      {values.map((value, i) => (
        <span
          // Positional keys are correct here: these are anonymous samples in a
          // fixed-width window, not identified entities. Keying by value would
          // remount every bar that happened to repeat a number.
          key={i}
          className={cn(
            'rounded-[1px] transition-[height,background-color] duration-200 ease-out',
            variant === 'levels' ? 'w-[3px]' : 'flex-1',
          )}
          style={
            variant === 'segments'
              ? { height: '100%', backgroundColor: value > 0 ? lit : unlit }
              : {
                  height: `${clampPct(value)}%`,
                  minHeight: 2,
                  // Gradient rather than a flat fill so a tall bar reads as an
                  // emission and a short one still shows its footing.
                  backgroundImage: `linear-gradient(180deg, ${lit}, ${toneColor(tone, 0.15)})`,
                }
          }
        />
      ))}
    </div>
  );
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}
