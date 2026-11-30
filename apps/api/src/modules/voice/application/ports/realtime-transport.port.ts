export const REALTIME_TRANSPORT = Symbol('RealtimeTransport');

/** Passed to the voice worker as job metadata. */
export interface AgentDispatchMetadata {
  voiceSessionId: string;
  agentSessionId: string;
  agentId: string;
  userId: string;
}

export interface RoomGrant {
  roomName: string;
  token: string;
  url: string;
  expiresAt: Date;
}

/**
 * Realtime media transport.
 *
 * LiveKit is behind this port so the domain and use cases never import the
 * vendor SDK — the media provider is a swappable infrastructure detail.
 */
export interface RealtimeTransportPort {
  /** Whether the transport is configured and usable. */
  isConfigured(): boolean;

  /**
   * Provision a room, request an agent worker, and mint a participant token.
   *
   * `dispatch` is handed to the worker as job metadata: it is how the worker
   * knows which agent session to attribute turns to. Without it the worker
   * cannot call the turn runtime and falls back to a generic assistant.
   */
  createRoom(
    sessionId: string,
    userId: string,
    dispatch: AgentDispatchMetadata,
  ): Promise<RoomGrant>;

  /** Mint a fresh token for an existing room (client-side refresh). */
  refreshToken(roomName: string, userId: string): Promise<RoomGrant>;

  /** Tear down the room, disconnecting every participant. */
  closeRoom(roomName: string): Promise<void>;
}
