/**
 * The voice contracts, mirroring what MindOs.Service returns.
 *
 * The RPC contract with the agent itself is in `lib/protocol.ts`; these are
 * only the HTTP shapes.
 */

/** Whether voice can be offered. */
export interface VoiceAvailability {
  readonly available: boolean;
}

/** Everything the browser needs to join a voice session. */
export interface VoiceSessionGrant {
  readonly sessionId: string;
  readonly url: string;
  readonly room: string;
  readonly identity: string;
  readonly token: string;
  readonly expiresAt: string;
}

/** Where voice is in its life cycle. */
export type VoicePhase =
  /** The server offers no voice: nothing is shown. */
  | 'unavailable'
  /** Ready: waiting for a click or Ctrl+Space. */
  | 'standby'
  | 'connecting'
  | 'live';
