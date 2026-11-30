import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api-error';
import { voiceApi } from '@/features/voice/api/voice.api';
import { voiceKeys } from '@/features/voice/api/keys';
import type { LiveSession, TranscriptLine } from '@/features/voice/lib/live-session';
import type { AgentState } from '@/features/voice/lib/protocol';
import { playTone } from '@/features/voice/lib/tones';
import type { VoicePhase } from '@/features/voice/types';

/** Lines kept on screen: enough to follow the exchange, few enough to stay glanceable. */
const MAX_LINES = 4;

/** What the voice dock reads and can do. */
export interface VoiceSessionController {
  readonly phase: VoicePhase;
  readonly agentState: AgentState;
  readonly userSpeaking: boolean;
  readonly reconnecting: boolean;
  readonly transcript: readonly TranscriptLine[];
  /** Latest app step the agent took, such as "Clicked Advance phase". */
  readonly activity: string;
  readonly error: string | undefined;
  readonly start: () => void;
  readonly end: () => void;
  readonly dismissError: () => void;
}

/**
 * Runs voice for the app. Mount once, in the authenticated shell.
 *
 * Availability is server state and comes from the query cache. The session
 * itself is not — a live WebRTC connection cannot be cached or refetched — so
 * it is held in refs and component state here.
 *
 * Ctrl+Space (⌘+Space on macOS) starts or ends a session from anywhere;
 * Escape ends one unless a dialog is open, in which case Escape belongs to
 * the dialog.
 */
export function useVoiceSession(): VoiceSessionController {
  const availability = useQuery({
    queryKey: voiceKeys.availability(),
    queryFn: voiceApi.getAvailability,
    // Changes only when the server is reconfigured and restarted.
    staleTime: Infinity,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status < 500) && failureCount < 2,
  });

  const [phase, setPhase] = useState<Exclude<VoicePhase, 'unavailable'>>('standby');
  const [agentState, setAgentState] = useState<AgentState>('connecting');
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [transcript, setTranscript] = useState<readonly TranscriptLine[]>([]);
  const [activity, setActivity] = useState('');
  const [error, setError] = useState<string>();

  const session = useRef<LiveSession | undefined>(undefined);
  const sessionId = useRef<string | undefined>(undefined);
  const phaseRef = useRef(phase);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const available = availability.data?.available === true;

  const end = useCallback(() => {
    void session.current?.close();
  }, []);

  const start = useCallback(() => {
    if (phaseRef.current !== 'standby') return;

    phaseRef.current = 'connecting';
    setPhase('connecting');
    setError(undefined);
    setTranscript([]);
    setActivity('');
    playTone('start');

    void (async () => {
      try {
        const grant = await voiceApi.start();
        sessionId.current = grant.sessionId;

        const { openLiveSession } = await import('@/features/voice/lib/live-session');

        session.current = await openLiveSession(grant, {
          onAgentState: setAgentState,
          onUserSpeaking: setUserSpeaking,
          onReconnecting: setReconnecting,
          onActivity: setActivity,
          onTranscript: (line) => {
            setTranscript((lines) =>
              [...lines.filter((existing) => existing.id !== line.id), line].slice(-MAX_LINES),
            );
          },
          onEnd: () => {
            void session.current?.close();
          },
          onClosed: (reason) => {
            const closing = sessionId.current;
            session.current = undefined;
            sessionId.current = undefined;

            // Best effort: the server also closes abandoned sessions when the
            // next one starts, so a failed call here loses nothing.
            if (closing !== undefined) void voiceApi.end(closing, reason).catch(() => undefined);

            playTone('stop');
            setUserSpeaking(false);
            setReconnecting(false);
            phaseRef.current = 'standby';
            setPhase('standby');
          },
        });

        void voiceApi.markActive(grant.sessionId).catch(() => undefined);
        phaseRef.current = 'live';
        setPhase('live');
      } catch (failure) {
        const abandoned = sessionId.current;
        session.current = undefined;
        sessionId.current = undefined;

        if (abandoned !== undefined) void voiceApi.end(abandoned, 'failed').catch(() => undefined);

        setError(describeFailure(failure));
        phaseRef.current = 'standby';
        setPhase('standby');
      }
    })();
  }, []);

  useEffect(() => {
    if (!available) return undefined;

    const onKey = (event: KeyboardEvent) => {
      const toggle =
        event.code === 'Space' &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey;

      if (toggle && phaseRef.current === 'standby') {
        event.preventDefault();
        start();
      } else if (toggle && phaseRef.current === 'live') {
        event.preventDefault();
        end();
      } else if (
        event.key === 'Escape' &&
        phaseRef.current === 'live' &&
        document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]') === null
      ) {
        end();
      }
    };

    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [available, start, end]);

  // Leaving the authenticated shell — sign-out included — closes the session.
  useEffect(
    () => () => {
      void session.current?.close();
    },
    [],
  );

  return {
    phase: available ? phase : 'unavailable',
    agentState,
    userSpeaking,
    reconnecting,
    transcript,
    activity,
    error,
    start,
    end,
    dismissError: () => {
      setError(undefined);
    },
  };
}

/** Turns a start failure into a sentence the user can act on. */
function describeFailure(failure: unknown): string {
  if (failure instanceof Error && failure.name === 'NotAllowedError') {
    return 'The microphone is blocked. Allow it for this site in the browser’s site settings, then try again.';
  }

  if (failure instanceof Error && failure.name === 'NotFoundError') {
    return 'No microphone was found. Connect one and try again.';
  }

  return failure instanceof Error ? failure.message : 'Voice could not start.';
}
