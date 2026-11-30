import { apiRequest } from '@/lib/api-client';
import type { VoiceAvailability, VoiceSessionGrant } from '@/features/voice/types';

/**
 * The voice endpoints.
 *
 * Paths appear here and nowhere else. LiveKit credentials never reach the
 * browser: starting a session hands over a short-lived token for one room.
 */
export const voiceApi = {
  /** Whether the server can offer voice at all. */
  getAvailability: (): Promise<VoiceAvailability> => apiRequest<VoiceAvailability>('/api/voice'),

  /** Opens a session: a fresh room, a join token, and the agent dispatched on join. */
  start: (): Promise<VoiceSessionGrant> =>
    apiRequest<VoiceSessionGrant>('/api/voice/sessions', {
      method: 'POST',
      body: {
        locale: navigator.language,
        // Lets the agent greet by local time of day — "good evening" at 9 pm.
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    }),

  /** Records that the agent joined and the conversation is live. */
  markActive: async (sessionId: string): Promise<void> => {
    await apiRequest<undefined>(`/api/voice/sessions/${sessionId}/active`, { method: 'POST' });
  },

  /** Closes a session. Idempotent on the server, so racing callers are harmless. */
  end: async (sessionId: string, reason: string): Promise<void> => {
    await apiRequest<undefined>(`/api/voice/sessions/${sessionId}/end`, {
      method: 'POST',
      body: { reason },
    });
  },
} as const;
