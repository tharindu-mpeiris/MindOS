import type { Tone } from '@/lib/hud-tone';
import type {
  MissionLogLevel,
  MissionMetricKey,
  MissionObjectiveStatus,
  MissionPhaseStatus,
  MissionSignalState,
  MissionStatus,
  PathRelevance,
} from '@/features/mission/types';

/**
 * Status to tone, for every state the HUD renders.
 *
 * This is the boundary the API's "a DTO never carries a colour" rule hands off
 * to. The server classifies a state; this file says what that class looks like;
 * `lib/hud-tone.ts` says what the look resolves to. Three steps, each with one
 * job — and re-tinting the palette touches only the third.
 */

export const PHASE_STATUS_TONE: Record<MissionPhaseStatus, Tone> = {
  PENDING: 'idle',
  ACTIVE: 'accent',
  DONE: 'ok',
  SKIPPED: 'idle',
};

export const OBJECTIVE_STATUS_TONE: Record<MissionObjectiveStatus, Tone> = {
  QUEUED: 'idle',
  RUNNING: 'accent',
  DONE: 'ok',
  FAILED: 'danger',
};

export const LOG_LEVEL_TONE: Record<MissionLogLevel, Tone> = {
  OK: 'ok',
  RUN: 'accent',
  INFO: 'idle',
  WARN: 'warn',
  ERROR: 'danger',
};

export const SIGNAL_STATE_TONE: Record<MissionSignalState, Tone> = {
  HELD: 'ok',
  BLOCKED: 'danger',
  WATCHING: 'accent',
  FILTERED: 'danger',
  THROTTLED: 'warn',
  DEGRADED: 'warn',
};

export const METRIC_TONE: Record<MissionMetricKey, Tone> = {
  FOCUS_INTENSITY: 'accent',
  PATH_CONFIDENCE: 'ok',
  TOOL_THROUGHPUT: 'info',
  HEARTBEAT: 'accent',
};

export const PATH_RELEVANCE_TONE: Record<PathRelevance, Tone> = {
  RELEVANT: 'ok',
  EXPLORING: 'accent',
  PRUNED: 'idle',
};

export const MISSION_STATUS_TONE: Record<MissionStatus, Tone> = {
  PLANNED: 'idle',
  RUNNING: 'accent',
  PAUSED: 'warn',
  COMPLETED: 'ok',
  ABORTED: 'idle',
  FAILED: 'danger',
};
