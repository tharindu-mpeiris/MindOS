import { cn } from '@/lib/utils';
import { toneColor, type Tone } from '@/lib/hud-tone';

/**
 * A live-status emitter: a glowing dot, optionally inside an expanding ring.
 *
 * Used for the header's "agent active" indicator, the mission radar's core, and
 * the log panel's streaming light. All three were drawn separately in the
 * source design with three copies of the same box-shadow.
 *
 * Motion is decorative — `prefers-reduced-motion` stills it via the global rule
 * in `globals.css`, and the dot alone still conveys the state.
 */
export function Beacon({
  tone = 'accent',
  size = 9,
  /** The expanding ring. Off for a plain status dot. */
  ring = false,
  /** Slow opacity pulse on the dot itself. */
  pulse = false,
  className,
}: {
  tone?: Tone;
  size?: number;
  ring?: boolean;
  pulse?: boolean;
  className?: string;
}) {
  const color = toneColor(tone, 1);

  return (
    <span
      aria-hidden
      className={cn(
        'relative inline-flex flex-none items-center justify-center',
        className,
      )}
      // The ring grows to 1.8× the dot, so the box has to be wide enough to
      // hold it without the parent's overflow clipping the throw.
      style={ring ? { width: size * 2.9, height: size * 2.9 } : undefined}
    >
      {ring && (
        <span
          className="absolute inset-0 animate-hud-ring rounded-full border"
          style={{ borderColor: toneColor(tone, 0.5) }}
        />
      )}
      <span
        className={cn('rounded-full', pulse && 'animate-hud-pulse')}
        style={{
          width: size,
          height: size,
          backgroundColor: color,
          boxShadow: `0 0 ${size + 3}px ${Math.round(size / 3)}px ${toneColor(tone, 0.8)}`,
        }}
      />
    </span>
  );
}
