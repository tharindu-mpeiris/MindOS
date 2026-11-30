import { MicroLabel } from '@/components/atoms/micro-label';
import { ProgressTrack } from '@/components/atoms/progress-track';
import { StatusDot } from '@/components/atoms/status-dot';
import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * One stage in the pipeline footer.
 *
 * The active step is the only one that pulses and the only one whose title is
 * shown at full strength — on a rail of five, the question being answered at a
 * glance is "which one is running", not "what are all five called".
 */
export function PipelineStep({
  label,
  title,
  percent,
  tone,
  isActive,
}: {
  label: string;
  title: string;
  percent: number;
  tone: Tone;
  isActive: boolean;
}) {
  const classes = toneClasses(tone);

  return (
    <li className="min-w-0 flex-1 space-y-2">
      <div className="flex items-center gap-2">
        <StatusDot tone={tone} live={isActive} size={5} />
        <MicroLabel size="sm" className={cn(isActive && classes.text)}>
          {label}
        </MicroLabel>
      </div>

      <p
        className={cn(
          'truncate text-[11px] leading-none transition-colors',
          isActive ? 'text-hud-strong' : 'text-hud-text/40',
        )}
      >
        {title}
      </p>

      <ProgressTrack percent={percent} tone={tone} />
    </li>
  );
}
