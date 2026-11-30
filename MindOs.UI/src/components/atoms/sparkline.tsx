import { toneColor, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * The trailing window beneath a gauge.
 *
 * Normalises against the window's own range rather than a fixed 0–100, so a
 * metric that moves within a narrow band still reads as movement instead of a
 * flat line near the floor. A flat series is drawn down the middle rather than
 * at the bottom, which is what a zero-range normalisation would otherwise do.
 */
export function Sparkline({
  points,
  tone = 'accent',
  className,
}: {
  points: readonly number[];
  tone?: Tone;
  className?: string;
}) {
  // Two points are the minimum that can describe a direction.
  if (points.length < 2) {
    return <div aria-hidden className={cn('h-6', className)} />;
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min;

  const path = points
    .map((value, index) => {
      const x = (index / (points.length - 1)) * 100;
      const y = range === 0 ? 50 : 100 - ((value - min) / range) * 100;

      return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className={cn('h-6 w-full', className)}
    >
      <path
        d={path}
        fill="none"
        stroke={toneColor(tone, 0.7)}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
