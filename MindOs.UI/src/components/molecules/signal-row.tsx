import { StatusDot } from '@/components/atoms/status-dot';
import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * One row in the external-posture or suppression panel.
 *
 * The state word is always written out next to the dot. A row that conveyed its
 * condition by colour alone would be unreadable to anyone who cannot
 * distinguish the hues — and these rows are the safety posture, which is the
 * last thing that should depend on colour vision.
 */
export function SignalRow({
  label,
  state,
  tone,
}: {
  label: string;
  state: string;
  tone: Tone;
}) {
  const classes = toneClasses(tone);

  return (
    <li className="flex items-center justify-between gap-3 py-[5px]">
      <div className="flex min-w-0 items-center gap-2.5">
        <StatusDot tone={tone} size={5} />
        <span className="truncate text-[12px] text-hud-text/80">{label}</span>
      </div>

      <span className={cn('shrink-0 font-mono text-[9px] tracking-[0.12em]', classes.text)}>
        {state}
      </span>
    </li>
  );
}
