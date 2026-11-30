import type { MissionObjectiveStatus } from '@mindos/shared';
import { cn } from '@/lib/utils';
import {
  OBJECTIVE_STATUS_TONE,
  tone as toneClasses,
  toneColor,
} from '@/lib/hud-tone';

/** The glyph in the leading box. Empty for a queued objective. */
const MARK: Record<MissionObjectiveStatus, string> = {
  DONE: '✓',
  RUNNING: '›',
  FAILED: '✕',
  QUEUED: '',
};

/**
 * One objective inside the active phase.
 *
 * Status is carried three ways — the glyph, the row tint, and the trailing
 * state word — because this row is the primary answer to "what is the agent
 * doing right now" and it has to survive being read at a glance, on a dim
 * screen, by someone who cannot distinguish the tints.
 */
export function ObjectiveRow({
  label,
  status,
  className,
}: {
  label: string;
  status: MissionObjectiveStatus;
  className?: string;
}) {
  const tone = OBJECTIVE_STATUS_TONE[status];
  const classes = toneClasses(tone);
  const isTerminalMark = status === 'DONE';

  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-md border px-2.5 py-1.5 transition-colors duration-300',
        classes.softBg,
        classes.border,
        className,
      )}
    >
      <span
        aria-hidden
        className="flex h-3.5 w-3.5 flex-none items-center justify-center rounded border font-mono text-[9px] font-bold"
        style={{
          borderColor: toneColor(tone, status === 'QUEUED' ? 0.25 : 1),
          // A completed objective gets a filled mark; anything else stays an
          // outline, so "done" is legible from the shape alone.
          backgroundColor: isTerminalMark
            ? toneColor(tone, 1)
            : status === 'RUNNING'
              ? toneColor(tone, 0.25)
              : 'transparent',
          color: isTerminalMark ? 'hsl(var(--hud-void))' : toneColor(tone, 1),
        }}
      >
        {MARK[status]}
      </span>

      <span
        className={cn(
          'min-w-0 flex-1 text-[11.5px] font-semibold leading-snug',
          status === 'QUEUED' ? 'text-hud-dim/40' : classes.text,
        )}
      >
        {label}
      </span>

      <span
        className={cn(
          'flex-none font-mono text-[8.5px] font-semibold uppercase tracking-[0.1em]',
          classes.text,
        )}
      >
        {status}
      </span>
    </div>
  );
}
