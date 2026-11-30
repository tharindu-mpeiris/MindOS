import type { ReactNode } from 'react';
import { MicroLabel } from '@/components/atoms/micro-label';
import { StatusDot } from '@/components/atoms/status-dot';
import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * An inline message in the HUD's own voice — an error, a warning, a note.
 *
 * Takes a `Tone` rather than a variant name, so it shares the one
 * state-to-colour mapping with every other surface. `role="status"` by default
 * and `role="alert"` for the danger tone: an alert interrupts the screen reader
 * immediately, which is right for a failure and wrong for a note.
 */
export function Notice({
  children,
  label,
  tone = 'warn',
  className,
}: {
  children: ReactNode;
  label?: string;
  tone?: Tone;
  className?: string;
}) {
  const classes = toneClasses(tone);

  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-lg border px-4 py-3',
        classes.border,
        classes.softBg,
        className,
      )}
    >
      <StatusDot tone={tone} className="mt-1.5" />

      <div className="min-w-0 space-y-1">
        {label !== undefined && (
          <MicroLabel as="div" className={classes.text}>
            {label}
          </MicroLabel>
        )}

        <p className="text-sm leading-relaxed text-hud-text/90">{children}</p>
      </div>
    </div>
  );
}
