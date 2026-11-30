import type { EndReason, VoiceSessionStatus } from '../../domain/voice-session';

export const VOICE_SESSION_REPOSITORY = Symbol('VoiceSessionRepository');

export interface VoiceSessionRecord {
  id: string;
  userId: string;
  agentSessionId: string;
  roomName: string;
  status: VoiceSessionStatus;
  locale: string;
  turnCount: number;
  interruptionCount: number;
  recordingEnabled: boolean;
  startedAt: Date;
  connectedAt: Date | null;
  endedAt: Date | null;
}

export interface CreateSessionInput {
  userId: string;
  agentId: string;
  locale: string;
  recordingEnabled: boolean;
}

export interface CreatedSession {
  voiceSessionId: string;
  agentSessionId: string;
}

/**
 * Raised by the adapter when the `voice_sessions_one_active` partial unique
 * index rejects a second concurrent session.
 *
 * The adapter translates the database's `P2002` into this so the use case
 * never has to know Prisma exists — that translation is exactly what the
 * dependency rule is protecting.
 */
export class ActiveSessionConflict extends Error {
  constructor(readonly existingSessionId: string | null) {
    super('An active voice session already exists');
    this.name = 'ActiveSessionConflict';
  }
}

/**
 * Persistence for voice sessions.
 *
 * Every method takes `userId` — the row-scoping discipline that keeps a future
 * tenancy change a schema migration rather than a query audit.
 */
export interface VoiceSessionRepositoryPort {
  /**
   * Create the agent session and its voice session together.
   * Throws `ActiveSessionConflict` if one is already active.
   */
  create(input: CreateSessionInput): Promise<CreatedSession>;

  /** Compensating action when room provisioning fails after the row exists. */
  markFailed(id: string, reason: EndReason): Promise<void>;

  attachRoom(id: string, roomName: string): Promise<void>;

  markConnected(id: string, userId: string): Promise<void>;

  findById(id: string, userId: string): Promise<VoiceSessionRecord | null>;

  findActiveId(userId: string): Promise<string | null>;

  /** Ends both the voice session and its agent session. */
  end(id: string, userId: string, reason: EndReason): Promise<void>;

  incrementInterruptions(id: string): Promise<void>;

  /** Resolve (or lazily create) the user's default voice agent. */
  resolveDefaultAgentId(userId: string): Promise<string>;

  /** Remove an orphaned agent session when voice-session creation failed. */
  deleteAgentSession(agentSessionId: string): Promise<void>;
}
