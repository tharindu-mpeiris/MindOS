import { StatusDot } from '@/components/atoms/status-dot';
import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * One line in the objective tracker.
 *
 * A button, not a div with a click handler: an objective can be advanced from
 * here, and that makes it a control — it needs to be reachable by keyboard and
 * announced as something that can be pressed.
 */
export function ObjectiveRow({
  label,
  status,
  tone,
  isDone,
  onToggle,
}: {
  label: string;
  status: string;
  tone: Tone;
  isDone: boolean;
  onToggle?: (() => void) | undefined;
}) {
  const classes = toneClasses(tone);

  const content = (
    <>
      <StatusDot tone={tone} live={status === 'RUNNING'} size={5} />

      <span
        className={cn(
          'min-w-0 flex-1 truncate text-left text-[12px] transition-colors',
          isDone ? 'text-hud-text/40 line-through decoration-hud-text/25' : 'text-hud-text/85',
        )}
      >
        {label}
      </span>

      <span className={cn('font-mono text-[9px] tracking-[0.12em]', classes.text)}>
        {status}
      </span>
    </>
  );

  const shared = 'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5';

  if (onToggle === undefined) {
    return <li className={shared}>{content}</li>;
  }

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          shared,
          'transition-colors hover:bg-white/[0.04] focus-visible:outline-none',
        )}
      >
        {content}
      </button>
    </li>
  );
}
