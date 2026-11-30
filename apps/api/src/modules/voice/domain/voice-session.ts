import { HttpStatus } from '@nestjs/common';
import { DomainError } from '../../../core/errors/domain-error';

export type VoiceSessionStatus =
  | 'PROVISIONING'
  | 'CONNECTING'
  | 'ACTIVE'
  | 'RECONNECTING'
  | 'ENDED'
  | 'FAILED';

export type EndReason =
  | 'user_ended'
  | 'idle_timeout'
  | 'max_duration'
  | 'transport_lost'
  | 'error';

/** Room token lifetime. Short, refreshed by the client while the call runs. */
export const TOKEN_TTL_SECONDS = 15 * 60;

/** No speech for this long ends the session, after the agent says goodbye. */
export const IDLE_TIMEOUT_SECONDS = 120;

/** Hard cap on a single call, with a warning five minutes before. */
export const MAX_DURATION_SECONDS = 60 * 60;

export abstract class VoiceDomainError extends DomainError {}

export class ConcurrentVoiceSessionError extends VoiceDomainError {
  readonly code = 'SESSION_ALREADY_ACTIVE';
  readonly status = HttpStatus.CONFLICT;
  constructor(readonly existingSessionId: string) {
    super('A voice session is already active', { existingSessionId });
  }
}

export class VoiceTransportError extends VoiceDomainError {
  readonly code = 'VOICE_TRANSPORT_ERROR';
  readonly status = HttpStatus.SERVICE_UNAVAILABLE;
  constructor(detail: string) {
    super(`Voice transport unavailable: ${detail}`);
  }
}

export class VoiceNotConfiguredError extends VoiceDomainError {
  readonly code = 'VOICE_NOT_CONFIGURED';
  readonly status = HttpStatus.SERVICE_UNAVAILABLE;
  constructor() {
    super(
      'LiveKit is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET.',
    );
  }
}

export class VoiceSessionNotFoundError extends VoiceDomainError {
  readonly code = 'VOICE_SESSION_NOT_FOUND';
  readonly status = HttpStatus.NOT_FOUND;
  constructor(id: string) {
    super('Voice session not found', { id });
  }
}

/** One room per session, never reused — reuse leaks audio between calls. */
export function roomNameFor(sessionId: string): string {
  return `mindos-${sessionId}`;
}
