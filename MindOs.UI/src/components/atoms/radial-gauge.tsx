import { toneColor, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * The instrument dial behind each metric readout.
 *
 * An SVG arc rather than a canvas: four of these render at once and each
 * repaints when its value changes, which a canvas would do by clearing and
 * redrawing the whole surface. A stroked circle with a dash offset animates
 * through CSS instead and costs nothing between updates.
 *
 * Decorative — the value is written out beside it — so it carries no accessible
 * name of its own.
 */
export function RadialGauge({
  /** 0–100. Clamped. */
  percent,
  tone = 'accent',
  size = 60,
  className,
}: {
  percent: number;
  tone?: Tone;
  size?: number;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));

  // A three-quarter arc, not a full circle: the gap at the bottom is what makes
  // it read as an instrument rather than a progress ring.
  const sweep = 0.75;
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const arcLength = circumference * sweep;

  return (
    <svg
      aria-hidden
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={cn('shrink-0 -rotate-[135deg]', className)}
    >
      <circle
        cx="24"
        cy="24"
        r={radius}
        fill="none"
        stroke={toneColor(tone, 0.12)}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${String(arcLength)} ${String(circumference)}`}
      />
      <circle
        cx="24"
        cy="24"
        r={radius}
        fill="none"
        stroke={toneColor(tone, 0.9)}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${String(arcLength * (clamped / 100))} ${String(circumference)}`}
        className="transition-[stroke-dasharray] duration-500 ease-spring"
      />
    </svg>
  );
}
