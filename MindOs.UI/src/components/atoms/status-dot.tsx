import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * The small emitter dot that reports a single live state.
 *
 * Takes a `Tone`, never a colour. Decorative on its own — the state is always
 * written out next to it — so it carries no accessible name of its own; a dot
 * that conveyed meaning only by hue would be unreadable to a third of users
 * anyway.
 */
export function StatusDot({
  tone = 'accent',
  /** Whether the dot pulses, for a state that is actively changing. */
  live = false,
  size = 6,
  className,
}: {
  tone?: Tone;
  live?: boolean;
  size?: number;
  className?: string;
}) {
  const classes = toneClasses(tone);

  return (
    <span
      aria-hidden
      className={cn(
        'inline-block shrink-0 rounded-full',
        classes.bg,
        classes.glow,
        live && 'animate-hud-pulse',
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}
