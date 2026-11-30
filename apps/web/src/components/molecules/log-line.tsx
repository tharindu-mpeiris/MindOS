import type { MissionEventDTO } from '@mindos/shared';
import { cn } from '@/lib/utils';
import { LOG_LEVEL_TONE, tone as toneClasses } from '@/lib/hud-tone';

/**
 * One line of the terminal log: timestamp, source tag, message.
 *
 * The time is formatted client-side from the event's ISO instant rather than
 * being sent pre-rendered, so it lands in the reader's timezone and is not
 * frozen at whatever the server's locale happened to be.
 */
export function LogLine({
  event,
  className,
}: {
  event: MissionEventDTO;
  className?: string;
}) {
  const tone = LOG_LEVEL_TONE[event.level];

  return (
    <div className={cn('flex gap-2 font-mono text-[10.5px] leading-relaxed', className)}>
      <time
        dateTime={event.occurredAt}
        className="flex-none text-hud-label/30"
      >
        {formatTime(event.occurredAt)}
      </time>
      <span className={cn('w-9 flex-none font-semibold', toneClasses(tone).text)}>
        {event.tag}
      </span>
      <span className="min-w-0 flex-1 break-words text-hud-dim/60">
        {event.text}
      </span>
    </div>
  );
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
