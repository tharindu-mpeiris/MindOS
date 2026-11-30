import type { TurnState } from '../../domain/turn-state';

export const TURN_REPOSITORY = Symbol('TurnRepository');

export type TurnStatus =
  | 'RUNNING'
  | 'COMPLETED'
  | 'INTERRUPTED'
  | 'FAILED'
  | 'TIMED_OUT'
  | 'HANDED_OFF';

export type TurnInputSource = 'TEXT' | 'VOICE' | 'SYSTEM';
export type SessionModality = 'TEXT' | 'VOICE';

export interface StartTurnInput {
  sessionId: string;
  userId: string;
  agentId: string;
  input: string;
  inputSource: TurnInputSource;
  promptId?: string;
  promptVersion?: number;
  model?: string;
}

export interface TurnTimings {
  ttftMs?: number;
  firstAudioMs?: number;
  totalMs?: number;
  contextMs?: number;
  sttMs?: number;
  ttsTtfbMs?: number;
}

export interface TurnUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  costUsd?: number;
}

export interface FinalizeTurnInput {
  status: TurnStatus;
  state: TurnState;
  /** What the user actually received. Truncated to spoken audio on barge-in. */
  response?: string;
  /** The complete generation. Analytics only; never re-fed to the model. */
  fullResponse?: string;
  interruptedAtMs?: number;
  error?: string;
  errorClass?: string;
  timings?: TurnTimings;
  usage?: TurnUsage;
  retrievedMemoryIds?: string[];
  retrievedChunkIds?: string[];
  contextPrefetchHit?: boolean;
  handoffToAgentId?: string;
}

export interface RecordExecutionInput {
  turnId: string;
  userId: string;
  toolName: string;
  toolSource: 'BUILTIN' | 'MCP' | 'HTTP';
  sideEffect: 'READ' | 'WRITE' | 'EXTERNAL';
  arguments: unknown;
  result?: unknown;
  ok: boolean;
  errorClass?: string;
  errorMsg?: string;
  attempts?: number;
  durationMs?: number;
  timedOut?: boolean;
  idempotencyKey?: string;
  confirmationRequired?: boolean;
  confirmedByUser?: boolean;
  mcpServerId?: string;
}

export interface TurnRecord {
  id: string;
  sessionId: string;
  index: number;
  input: string;
  response: string | null;
  status: TurnStatus;
}

export interface EnsureSessionInput {
  userId: string;
  agentId: string;
  chatId?: string;
  modality: SessionModality;
}

/**
 * Persistence for agent sessions and turns.
 *
 * Every method takes `userId`. Not because auth is enabled — it is not — but
 * because the row-scoping discipline is what makes tenancy a schema change
 * later rather than an audit of every query in the codebase.
 */
export interface TurnRepositoryPort {
  /**
   * The user's default assistant, created on first use.
   *
   * Single-user mode has no onboarding step to create one, and a session
   * cannot exist without an agent — so the first conversation must be able to
   * bring one into being rather than failing on a missing foreign key.
   */
  ensureDefaultAgent(userId: string, modality: SessionModality): Promise<string>;
  ensureSession(input: EnsureSessionInput): Promise<string>;
  startTurn(input: StartTurnInput): Promise<{ id: string; index: number }>;
  finalizeTurn(
    turnId: string,
    userId: string,
    input: FinalizeTurnInput,
  ): Promise<void>;
  recordExecution(input: RecordExecutionInput): Promise<void>;
  findTurn(turnId: string, userId: string): Promise<TurnRecord | null>;
  endSession(
    sessionId: string,
    userId: string,
    status: 'ENDED' | 'HANDED_OFF' | 'FAILED',
  ): Promise<void>;
}
