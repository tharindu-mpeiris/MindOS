'use client';

import { create } from 'zustand';
import type { AgentState } from '@mindos/shared';

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed';

interface VoiceSessionState {
  sessionId: string | null;
  agentState: AgentState;
  connection: ConnectionStatus;
  /** 0..1 mic amplitude. Updated ~60×/second — never put this in Query. */
  micLevel: number;
  isMuted: boolean;
  /** Interim STT text; rendered at reduced opacity until final. */
  interimTranscript: string;
  finalTranscript: string;
  error: string | null;

  setSession: (id: string | null) => void;
  setAgentState: (state: AgentState) => void;
  setConnection: (status: ConnectionStatus) => void;
  setMicLevel: (level: number) => void;
  toggleMute: () => void;
  setInterim: (text: string) => void;
  setFinal: (text: string) => void;
  setError: (message: string | null) => void;
  reset: () => void;
}

const INITIAL = {
  sessionId: null,
  agentState: 'idle' as AgentState,
  connection: 'idle' as ConnectionStatus,
  micLevel: 0,
  isMuted: false,
  interimTranscript: '',
  finalTranscript: '',
  error: null,
};

/**
 * Ephemeral voice-session state.
 *
 * Deliberately separate from TanStack Query. Four kinds of state, four tools —
 * conflating them is how frontends rot:
 *   server state      → TanStack Query
 *   realtime stream   → written into the Query cache by socket handlers
 *   ephemeral client  → here
 *   form state        → React Hook Form
 *
 * `micLevel` is the clearest justification: pushing a 60Hz value through a
 * cache would thrash it and re-render every subscriber. Read it with a
 * selector (`useVoiceSession((s) => s.micLevel)`) so only the orb re-renders.
 */
export const useVoiceSession = create<VoiceSessionState>((set) => ({
  ...INITIAL,

  setSession: (sessionId) => set({ sessionId }),
  setAgentState: (agentState) => set({ agentState }),
  setConnection: (connection) => set({ connection }),
  setMicLevel: (micLevel) => set({ micLevel }),
  toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),
  setInterim: (interimTranscript) => set({ interimTranscript }),
  setFinal: (finalTranscript) => set({ finalTranscript, interimTranscript: '' }),
  setError: (error) => set({ error }),
  reset: () => set(INITIAL),
}));
