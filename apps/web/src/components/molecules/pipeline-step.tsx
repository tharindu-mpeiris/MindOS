import type { MissionPhaseDTO } from '@mindos/shared';
import { cn } from '@/lib/utils';
import { ProgressTrack } from '@/components/atoms/progress-track';
import { PHASE_STATUS_TONE, tone as toneClasses, toneColor } from '@/lib/hud-tone';

/**
 * One step of the mission pipeline in the footer rail: an ordinal badge, the
 * phase name, and a progress meter.
 *
 * `progressPct` arrives already computed and clamped from the API — the client
 * deliberately does not derive it from `elapsedSec / durationSec`, so a browser
 * whose clock is skewed from the server's cannot render a bar that disagrees
 * with the pipeline's actual state.
 */
export function PipelineStep({
  phase,
  index,
  className,
}: {
  phase: MissionPhaseDTO;
  index: number;
  className?: string;
}) {
  const tone = PHASE_STATUS_TONE[phase.status];
  const classes = toneClasses(tone);
  const done = phase.status === 'DONE';
  const active = phase.status === 'ACTIVE';
  const filled = done || active;

  return (
    <div className={cn('flex min-w-0 flex-1 flex-col gap-1.5', className)}>
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="flex h-4 w-4 flex-none items-center justify-center rounded-full border font-mono text-[8.5px] font-bold"
          style={{
            borderColor: toneColor(tone, filled ? 1 : 0.25),
            backgroundColor: filled ? toneColor(tone, 1) : 'transparent',
            color: filled ? 'hsl(var(--hud-void))' : toneColor(tone, 0.6),
          }}
        >
          {done ? '✓' : active ? '›' : index + 1}
        </span>
        <span
          className={cn(
            'min-w-0 flex-1 truncate font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em]',
            active ? 'text-hud-strong' : classes.text,
          )}
        >
          {phase.label}
        </span>
      </div>
      <ProgressTrack
        value={phase.progressPct}
        tone={tone}
        ariaLabel={`${phase.label} phase progress`}
      />
    </div>
  );
}
