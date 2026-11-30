import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * One line in the terminal log.
 *
 * Three columns on a fixed grid — time, tag, message — so the tags align down
 * the panel and the eye can scan one column rather than re-finding the message
 * on every row. Mono with tabular figures, so a changing timestamp does not
 * shift the line beside it.
 */
export function LogLine({
  timestamp,
  tag,
  text,
  tone,
}: {
  timestamp: string;
  tag: string;
  text: string;
  tone: Tone;
}) {
  const classes = toneClasses(tone);

  return (
    <li className="grid grid-cols-[auto_auto_1fr] items-baseline gap-x-2.5 py-[3px] font-mono text-[11px] leading-snug">
      <time className="tabular-nums text-hud-text/35">{timestamp}</time>

      <span className={cn('w-[52px] shrink-0 truncate text-[9px] tracking-[0.1em]', classes.text)}>
        {tag}
      </span>

      <span className="min-w-0 break-words text-hud-text/75">{text}</span>
    </li>
  );
}
