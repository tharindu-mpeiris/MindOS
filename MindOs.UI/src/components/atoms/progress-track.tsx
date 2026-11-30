import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * The thin horizontal bar under every pipeline step.
 *
 * A div with a transform rather than an animated width: scaling composites on
 * the GPU, where animating width relayouts the row on every frame — and the
 * pipeline updates once a second while a phase runs.
 */
export function ProgressTrack({
  /** 0–100. Clamped, so a value past the end cannot overflow the track. */
  percent,
  tone = 'accent',
  className,
}: {
  percent: number;
  tone?: Tone;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const classes = toneClasses(tone);

  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('h-0.5 w-full overflow-hidden rounded-full bg-white/[0.06]', className)}
    >
      <div
        className={cn('h-full w-full origin-left transition-transform duration-500 ease-spring', classes.bg)}
        style={{ transform: `scaleX(${String(clamped / 100)})` }}
      />
    </div>
  );
}
