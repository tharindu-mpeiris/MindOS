import { HudPanel } from '@/components/molecules/hud-panel';
import { LogLine } from '@/components/molecules/log-line';
import { LOG_LEVEL_TONE } from '@/features/mission/mission-tone';
import type { MissionEvent } from '@/features/mission/types';

/**
 * The mission's terminal.
 *
 * Newest at the top, which is the order the server sends and the order a log
 * being watched live wants: a new line appears where the eye already is,
 * instead of below the fold with the panel needing to scroll itself.
 *
 * A live region, but polite — these arrive several a second during an active
 * phase, and an assertive one would talk over everything else.
 */
export function TerminalLog({ events }: { events: readonly MissionEvent[] }) {
  return (
    <HudPanel label="Terminal" contentClassName="p-0">
      <div
        aria-live="polite"
        aria-atomic="false"
        className="scrollbar-thin max-h-[22rem] overflow-y-auto px-5 py-3"
      >
        {events.length === 0 ? (
          <p className="py-2 text-[12px] text-hud-text/40">No activity recorded yet.</p>
        ) : (
          <ul>
            {events.map((entry) => (
              <LogLine
                key={entry.id}
                timestamp={formatTime(entry.occurredAt)}
                tag={entry.tag}
                text={entry.text}
                tone={LOG_LEVEL_TONE[entry.level]}
              />
            ))}
          </ul>
        )}
      </div>
    </HudPanel>
  );
}

/** Wall-clock time to the second; the date is never useful on a live tail. */
function formatTime(isoTimestamp: string): string {
  return new Date(isoTimestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
