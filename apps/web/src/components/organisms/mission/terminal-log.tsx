'use client';

import { useEffect, useRef } from 'react';
import type { MissionEventDTO } from '@mindos/shared';
import { cn } from '@/lib/utils';
import { Beacon } from '@/components/atoms/beacon';
import { DataList } from '@/components/molecules/data-list';
import { HudPanel } from '@/components/molecules/hud-panel';
import { LogLine } from '@/components/molecules/log-line';

/**
 * The mission's terminal log.
 *
 * Follows the tail: new lines scroll into view automatically, but only while
 * the reader is already at the bottom. Someone who has scrolled up to read an
 * earlier line is not yanked back down every time the agent logs something —
 * that behaviour is the difference between a log you can read and one you can
 * only watch.
 */
export function TerminalLog({
  events,
  streaming,
  className,
}: {
  events: MissionEventDTO[];
  streaming: boolean;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !pinnedToBottom.current) return;
    element.scrollTop = element.scrollHeight;
  }, [events]);

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    // A few pixels of slack: sub-pixel scroll positions and momentum scrolling
    // rarely land exactly on the bottom.
    const distance =
      element.scrollHeight - element.scrollTop - element.clientHeight;
    pinnedToBottom.current = distance < 24;
  };

  return (
    <HudPanel
      title="TERMINAL LOG"
      trailing={
        <span className="flex items-center gap-1.5">
          <Beacon tone={streaming ? 'ok' : 'idle'} size={6} pulse={streaming} />
          <span
            className={cn(
              'font-mono text-[9px] font-semibold uppercase tracking-[0.1em]',
              streaming ? 'text-state-ok/80' : 'text-state-idle/70',
            )}
          >
            {streaming ? 'STREAMING' : 'IDLE'}
          </span>
        </span>
      }
      className={cn('flex flex-col overflow-hidden', className)}
    >
      <div
        ref={scrollRef}
        onScroll={onScroll}
        // `log` + polite: new lines are announced without interrupting, which is
        // right for a stream that can produce several entries a second.
        role="log"
        aria-live="polite"
        aria-label="Mission terminal log"
        className="min-h-0 flex-1 overflow-y-auto scrollbar-thin"
      >
        <DataList
          items={events}
          keyOf={(event) => event.id}
          empty="Awaiting telemetry"
          renderItem={(event) => <LogLine event={event} />}
          className="flex flex-col gap-1"
        />
      </div>
    </HudPanel>
  );
}
