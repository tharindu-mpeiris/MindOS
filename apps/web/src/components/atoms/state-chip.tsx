import { cn } from '@/lib/utils';
import { tone as toneClasses, toneColor, type Tone } from '@/lib/hud-tone';

/**
 * A labelled state readout: a dot, a name, and the state it is in.
 *
 * One component covers the three places the source design drew this shape by
 * hand — the external-signal rows, the context-suppression rows, and the
 * hyperfocus lock badge. They differ only in whether the row is tinted and
 * whether the dot pulses.
 *
 * The state word is always rendered as text beside the dot. Color alone would
 * make "held" and "blocked" indistinguishable to a colorblind reader, and this
 * panel exists precisely to report a safety posture.
 */
export function StateChip({
  label,
  state,
  tone = 'accent',
  /** `solid` tints the row; `bare` is a hairline-separated list row. */
  variant = 'solid',
  pulse = false,
  className,
  /** Applied to the label itself — `className` styles the row around it. */
  labelClassName,
}: {
  label: React.ReactNode;
  state?: string;
  tone?: Tone;
  variant?: 'solid' | 'bare';
  pulse?: boolean;
  className?: string;
  labelClassName?: string;
}) {
  const classes = toneClasses(tone);

  return (
    <div
      className={cn(
        'flex items-center gap-2',
        variant === 'solid'
          ? cn('rounded-md border px-2.5 py-1.5', classes.softBg, classes.border)
          : 'border-b border-hud-line/[0.07] py-1',
        className,
      )}
    >
      {variant === 'solid' && (
        <span
          aria-hidden
          className={cn('h-1.5 w-1.5 flex-none rounded-full', pulse && 'animate-hud-pulse')}
          style={{ backgroundColor: toneColor(tone, 1) }}
        />
      )}
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          variant === 'solid'
            ? cn('text-[11px] font-semibold', classes.text)
            : 'text-[11px] text-hud-dim/50',
          labelClassName,
        )}
      >
        {label}
      </span>
      {state && (
        <span
          className={cn(
            'flex-none font-mono text-[9px] font-semibold uppercase tracking-[0.1em]',
            classes.text,
          )}
        >
          {state}
        </span>
      )}
    </div>
  );
}
