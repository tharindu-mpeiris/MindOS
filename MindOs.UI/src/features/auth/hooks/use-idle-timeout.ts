import { useCallback, useEffect, useRef, useState } from 'react';
import { env } from '@/lib/env';
import { authApi } from '@/features/auth/api/auth.api';
import { useAuth } from '@/features/auth/auth-context';
import { parseTimeSpanMs } from '@/features/auth/types';

/** How often the countdown re-renders. */
const TICK_MS = 1000;

/** The DOM events treated as the user being present. */
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;

export type IdlePhase = 'active' | 'warning' | 'expired';

export interface IdleTimeoutState {
  readonly phase: IdlePhase;
  /** Milliseconds until the session times out, floored at zero. */
  readonly remainingMs: number;
  /** Extends the session now, without waiting for the next activity event. */
  staySignedIn: () => void;
}

/**
 * Runs the client half of the idle timeout: a countdown, a warning, and a
 * sign-out when it reaches zero.
 *
 * The server is the authority — it ends the session on the next refresh
 * regardless of what this hook does. What this adds is that the user is told
 * before it happens rather than discovering it on their next click.
 *
 * Activity is reported on a throttle, not per event. A keystroke should not be
 * a network request, and the server only needs to hear from the client often
 * enough to beat its own deadline.
 */
export function useIdleTimeout(): IdleTimeoutState {
  const { status, session } = useAuth();

  /**
   * The most recent activity this client has itself observed, set on each
   * successful heartbeat.
   *
   * Deliberately not a mirror of the server's `lastSeenAt`. Copying a prop into
   * state needs an effect to keep the two in step, and calling setState from an
   * effect body triggers a cascading render on every session change. Holding
   * only the local half and combining the two below needs no effect at all.
   */
  const [localActivityAt, setLocalActivityAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  /** Guards the throttle without re-rendering on every event. */
  const lastReportedAt = useRef(0);

  const reportActivity = useCallback(
    (force: boolean) => {
      const timestamp = Date.now();

      if (!force && timestamp - lastReportedAt.current < env.activityHeartbeatMs) {
        return;
      }

      lastReportedAt.current = timestamp;

      void authApi
        .heartbeat()
        .then(() => {
          setLocalActivityAt(timestamp);
        })
        .catch(() => {
          // A failed heartbeat is not worth surfacing: the next one will
          // either succeed or the refresh path will end the session properly.
          // Reset the throttle so the following event retries promptly.
          lastReportedAt.current = 0;
        });
    },
    [],
  );

  // Activity listeners. Passive and on the window, so they never block a
  // scroll or interfere with a component's own handlers.
  useEffect(() => {
    if (status !== 'authenticated') {
      return;
    }

    const onActivity = () => {
      reportActivity(false);
    };

    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, onActivity, { passive: true });
    }

    // Returning to a backgrounded tab is activity, and it is the case most
    // likely to be close to the deadline.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        reportActivity(true);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, onActivity);
      }

      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [status, reportActivity]);

  // The countdown clock. Only runs while there is a session to count down.
  useEffect(() => {
    if (status !== 'authenticated') {
      return;
    }

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [status]);

  const staySignedIn = useCallback(() => {
    reportActivity(true);
  }, [reportActivity]);

  if (status !== 'authenticated' || session === null) {
    return { phase: 'active', remainingMs: Number.POSITIVE_INFINITY, staySignedIn };
  }

  const idleTimeoutMs = parseTimeSpanMs(session.idleTimeout);
  const warningLeadMs = parseTimeSpanMs(session.idleWarningLeadTime);

  // The later of what the server recorded and what this client has seen since.
  // The server's value is the floor; a heartbeat since then moves it forward.
  const lastActivityAt = Math.max(
    new Date(session.lastSeenAt).getTime(),
    localActivityAt ?? 0,
  );

  const remainingMs = Math.max(0, lastActivityAt + idleTimeoutMs - now);

  const phase: IdlePhase =
    remainingMs <= 0 ? 'expired' : remainingMs <= warningLeadMs ? 'warning' : 'active';

  // This hook only reports the state. Acting on `expired` is the dialog's job,
  // in an effect keyed to the phase — signing out from a render would be a
  // side effect in the wrong place.
  return { phase, remainingMs, staySignedIn };
}
