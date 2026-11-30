import { cn } from '@/lib/utils';
import { toneColor, type Tone } from '@/lib/hud-tone';

/**
 * A thin horizontal progress bar — the pipeline footer's phase meters, and any
 * other linear proportion.
 *
 * The fill is clamped rather than allowed to overflow: a phase that runs past
 * its nominal budget should read as full, not as a bar escaping its track.
 * (The API clamps too; this is belt-and-braces for values arriving from
 * anywhere else.)
 */
export function ProgressTrack({
  value,
  tone = 'accent',
  height = 3,
  ariaLabel,
  className,
}: {
  value: number;
  tone?: Tone;
  height?: number;
  ariaLabel?: string;
  className?: string;
}) {
  const pct = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;

  return (
    <div
      className={cn('overflow-hidden rounded-full', className)}
      style={{ height, backgroundColor: toneColor('idle', 0.12) }}
      {...(ariaLabel
        ? {
            role: 'progressbar',
            'aria-label': ariaLabel,
            'aria-valuenow': Math.round(pct),
            'aria-valuemin': 0,
            'aria-valuemax': 100,
          }
        : { 'aria-hidden': true })}
    >
      <div
        className="h-full transition-[width] duration-300 ease-linear"
        style={{ width: `${pct}%`, backgroundColor: toneColor(tone, 1) }}
      />
    </div>
  );
}
