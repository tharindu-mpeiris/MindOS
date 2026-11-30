'use client';

import { useEffect, useState } from 'react';

/**
 * Seconds elapsed since an instant, ticking once a second.
 *
 * Derived on the client rather than read from the snapshot's `uptimeSec`: that
 * field is only as fresh as the last message, so a mission with no activity
 * would show a frozen clock and read as though the HUD had disconnected.
 *
 * There is no risk of disagreeing with the server here — `startedAt` is the
 * authoritative value, and this only subtracts it from the current time. (Phase
 * *progress* is different: it depends on a budget the server owns, so it stays
 * server-computed and arrives over the socket.)
 *
 * Pass `null` to stop the timer — an ended mission should not keep counting.
 */
export function useElapsedSeconds(since: string | null): number {
  const [seconds, setSeconds] = useState(() => elapsed(since));

  useEffect(() => {
    setSeconds(elapsed(since));
    if (since === null) return;

    const timer = setInterval(() => setSeconds(elapsed(since)), 1_000);
    return () => clearInterval(timer);
  }, [since]);

  return seconds;
}

function elapsed(since: string | null): number {
  if (since === null) return 0;
  const start = new Date(since).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}
