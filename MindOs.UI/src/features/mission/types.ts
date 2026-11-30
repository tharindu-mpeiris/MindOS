/**
 * The Mission Control contracts, mirroring what MindOs.Service returns.
 *
 * One rule governs this file, carried over from the API: a DTO never carries a
 * colour. A state arrives as a status and is mapped to a tone exactly once, in
 * `mission-tone.ts`. That is what lets the HUD be re-tinted at runtime without
 * the server knowing. The one exception is `Mission.accent`, which is the
 * mission's own theme rather than a classification of a state.
 */

export const MISSION_STATUSES = [
  'PLANNED',
  'RUNNING',
  'PAUSED',
  'COMPLETED',
  'ABORTED',
  'FAILED',
] as const;

export type MissionStatus = (typeof MISSION_STATUSES)[number];

/** The fixed pipeline every mission walks, in order. */
export const MISSION_PHASE_KEYS = ['RECON', 'SCAN', 'ANALYZE', 'EXECUTE', 'REPORT'] as const;

export type MissionPhaseKey = (typeof MISSION_PHASE_KEYS)[number];

export type MissionPhaseStatus = 'PENDING' | 'ACTIVE' | 'DONE' | 'SKIPPED';

export type MissionObjectiveStatus = 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';

export type MissionLogLevel = 'OK' | 'RUN' | 'INFO' | 'WARN' | 'ERROR';

export type MissionMetricKey =
  | 'FOCUS_INTENSITY'
  | 'PATH_CONFIDENCE'
  | 'TOOL_THROUGHPUT'
  | 'HEARTBEAT';

export type MissionSignalGroup = 'EXTERNAL' | 'SUPPRESSION';

export type MissionSignalState =
  | 'HELD'
  | 'BLOCKED'
  | 'WATCHING'
  | 'FILTERED'
  | 'THROTTLED'
  | 'DEGRADED';

export type PathRelevance = 'RELEVANT' | 'EXPLORING' | 'PRUNED';

export interface Mission {
  readonly id: string;
  readonly title: string;
  readonly directive: string;
  readonly scope: string;
  /** Six-digit hex colour this mission tints the HUD with. */
  readonly accent: string;
  readonly status: MissionStatus;
  readonly focusLockPct: number;
  readonly agentId: string | null;
  readonly sessionId: string | null;
  readonly startedAt: string;
  readonly endedAt: string | null;
}

export interface MissionObjective {
  readonly id: string;
  readonly label: string;
  readonly ordinal: number;
  readonly status: MissionObjectiveStatus;
}

export interface MissionPhase {
  readonly id: string;
  readonly key: MissionPhaseKey;
  readonly label: string;
  readonly title: string;
  readonly ordinal: number;
  readonly status: MissionPhaseStatus;
  readonly durationSec: number;
  readonly elapsedSec: number;
  /** 0–100, derived server-side so every client agrees. */
  readonly progressPct: number;
  readonly objectives: readonly MissionObjective[];
}

export interface MissionEvent {
  readonly id: string;
  readonly level: MissionLogLevel;
  readonly tag: string;
  readonly text: string;
  readonly occurredAt: string;
}

export interface MissionMetric {
  readonly key: MissionMetricKey;
  readonly value: number;
  /** Oldest to newest trailing window, for the sparkline. */
  readonly history: readonly number[];
  readonly capturedAt: string;
}

export interface MissionSignal {
  readonly id: string;
  readonly key: string;
  readonly label: string;
  readonly group: MissionSignalGroup;
  readonly state: MissionSignalState;
  readonly updatedAt: string;
}

export interface SolutionPathNode {
  readonly id: string;
  readonly label: string;
  readonly relevance: PathRelevance;
  /** Normalised 0–1 layout hints; the canvas animates around them. */
  readonly x: number;
  readonly y: number;
  readonly score: number;
}

export interface SolutionPathEdge {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly relevance: PathRelevance;
}

export interface SolutionPath {
  readonly nodes: readonly SolutionPathNode[];
  readonly edges: readonly SolutionPathEdge[];
  readonly relevantPct: number;
}

export interface AgentSpec {
  readonly key: string;
  readonly value: string;
}

export interface AgentIdentity {
  readonly callsign: string;
  readonly specs: readonly AgentSpec[];
}

/** Everything the HUD renders, assembled server-side. */
export interface MissionSnapshot {
  readonly mission: Mission;
  readonly identity: AgentIdentity;
  readonly phases: readonly MissionPhase[];
  /** Index into `phases` of the active phase, or -1 when none is running. */
  readonly activePhaseIndex: number;
  readonly metrics: readonly MissionMetric[];
  readonly signals: readonly MissionSignal[];
  /** Newest first. */
  readonly events: readonly MissionEvent[];
  readonly path: SolutionPath;
  readonly uptimeSec: number;
}

export interface MissionSummary {
  readonly id: string;
  readonly title: string;
  readonly status: MissionStatus;
  readonly startedAt: string;
  readonly endedAt: string | null;
}

/* ── Realtime payloads ──────────────────────────────────────────────────── */

export interface MissionPhasePushed {
  readonly missionId: string;
  readonly phases: readonly MissionPhase[];
  readonly activePhaseIndex: number;
}

export interface MissionObjectivePushed {
  readonly missionId: string;
  readonly phaseId: string;
  readonly objective: MissionObjective;
}

/**
 * Display metadata for the gauge row.
 *
 * Mirrors the server's own map. Kept here as well because the gauges must
 * render before the first sample arrives, and the server sends this with the
 * snapshot rather than per reading.
 */
export const METRIC_META: Record<
  MissionMetricKey,
  { label: string; unit: string; note: string }
> = {
  FOCUS_INTENSITY: {
    label: 'FOCUS INTENSITY',
    unit: '%',
    note: 'Single-objective lock held',
  },
  PATH_CONFIDENCE: { label: 'PATH CONFIDENCE', unit: '%', note: 'Relevant routes only' },
  TOOL_THROUGHPUT: { label: 'TOOL THROUGHPUT', unit: '/s', note: 'Calls per second, live' },
  HEARTBEAT: { label: 'HEARTBEAT', unit: '', note: 'Turn latency band' },
};
