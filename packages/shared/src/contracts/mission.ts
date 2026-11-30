import { z } from 'zod';

/**
 * Mission Control contracts — the single source of truth for the HUD.
 *
 * One rule governs this file: **a DTO never carries a color.** The design these
 * types were derived from expressed every state as a literal hex (`'#4ade80'`
 * for done, `'#f87171'` for blocked, …), repeated across ~40 call sites. Here a
 * state is a `Tone` or a status enum; the mapping to a color happens exactly
 * once, in the web token layer (`apps/web/src/lib/hud-tone.ts`). That is what
 * lets the accent be re-tinted at runtime without touching the API.
 *
 * Enum members mirror the Prisma enums of the same name so the persistence
 * layer and the wire format never drift.
 */

// ── Vocabulary ───────────────────────────────────────────────────────────────

/**
 * Semantic severity/emphasis. Every HUD primitive takes a `Tone` rather than a
 * color, so a status only has to be classified once no matter how many surfaces
 * render it.
 */
export const TONES = ['accent', 'ok', 'warn', 'danger', 'idle', 'info'] as const;
export const toneSchema = z.enum(TONES);
export type Tone = (typeof TONES)[number];

export const MISSION_STATUSES = [
  'PLANNED',
  'RUNNING',
  'PAUSED',
  'COMPLETED',
  'ABORTED',
  'FAILED',
] as const;
export const missionStatusSchema = z.enum(MISSION_STATUSES);
export type MissionStatus = (typeof MISSION_STATUSES)[number];

/** The fixed pipeline every mission walks, in order. */
export const MISSION_PHASE_KEYS = [
  'RECON',
  'SCAN',
  'ANALYZE',
  'EXECUTE',
  'REPORT',
] as const;
export const missionPhaseKeySchema = z.enum(MISSION_PHASE_KEYS);
export type MissionPhaseKey = (typeof MISSION_PHASE_KEYS)[number];

export const MISSION_PHASE_STATUSES = [
  'PENDING',
  'ACTIVE',
  'DONE',
  'SKIPPED',
] as const;
export const missionPhaseStatusSchema = z.enum(MISSION_PHASE_STATUSES);
export type MissionPhaseStatus = (typeof MISSION_PHASE_STATUSES)[number];

export const MISSION_OBJECTIVE_STATUSES = [
  'QUEUED',
  'RUNNING',
  'DONE',
  'FAILED',
] as const;
export const missionObjectiveStatusSchema = z.enum(MISSION_OBJECTIVE_STATUSES);
export type MissionObjectiveStatus =
  (typeof MISSION_OBJECTIVE_STATUSES)[number];

export const MISSION_LOG_LEVELS = ['OK', 'RUN', 'INFO', 'WARN', 'ERROR'] as const;
export const missionLogLevelSchema = z.enum(MISSION_LOG_LEVELS);
export type MissionLogLevel = (typeof MISSION_LOG_LEVELS)[number];

/**
 * Signal states. External signals (sandbox isolation, egress, oversight) and
 * suppressed context sources share one vocabulary because they render
 * identically — a dot, a label, and a state word.
 */
export const MISSION_SIGNAL_STATES = [
  'HELD',
  'BLOCKED',
  'WATCHING',
  'FILTERED',
  'THROTTLED',
  'DEGRADED',
] as const;
export const missionSignalStateSchema = z.enum(MISSION_SIGNAL_STATES);
export type MissionSignalState = (typeof MISSION_SIGNAL_STATES)[number];

/** Signals split into two HUD panels; the row shape is identical. */
export const MISSION_SIGNAL_GROUPS = ['EXTERNAL', 'SUPPRESSION'] as const;
export const missionSignalGroupSchema = z.enum(MISSION_SIGNAL_GROUPS);
export type MissionSignalGroup = (typeof MISSION_SIGNAL_GROUPS)[number];

export const MISSION_METRIC_KEYS = [
  'FOCUS_INTENSITY',
  'PATH_CONFIDENCE',
  'TOOL_THROUGHPUT',
  'HEARTBEAT',
] as const;
export const missionMetricKeySchema = z.enum(MISSION_METRIC_KEYS);
export type MissionMetricKey = (typeof MISSION_METRIC_KEYS)[number];

export const PATH_RELEVANCES = ['RELEVANT', 'EXPLORING', 'PRUNED'] as const;
export const pathRelevanceSchema = z.enum(PATH_RELEVANCES);
export type PathRelevance = (typeof PATH_RELEVANCES)[number];

// ── Status → tone classification ─────────────────────────────────────────────
// Classify once, here, so the API, the HUD, and any future client agree.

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

/**
 * Display metadata for the gauge row. Units and captions belong with the metric
 * definition, not scattered through the components that render it.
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
  PATH_CONFIDENCE: {
    label: 'PATH CONFIDENCE',
    unit: '%',
    note: 'Relevant routes only',
  },
  TOOL_THROUGHPUT: {
    label: 'TOOL THROUGHPUT',
    unit: '/s',
    note: 'Calls per second, live',
  },
  HEARTBEAT: { label: 'HEARTBEAT', unit: '', note: 'Turn latency band' },
};

// ── Input schemas ────────────────────────────────────────────────────────────

export const createMissionObjectiveSchema = z.object({
  label: z.string().min(1).max(200),
});

export const createMissionPhaseSchema = z.object({
  key: missionPhaseKeySchema,
  title: z.string().min(1).max(200),
  /** Nominal budget in seconds; drives the pipeline progress bar. */
  durationSec: z.number().int().min(1).max(86_400).default(60),
  objectives: z.array(createMissionObjectiveSchema).max(20).default([]),
});
export type CreateMissionPhaseInput = z.infer<typeof createMissionPhaseSchema>;

export const createMissionSchema = z.object({
  title: z.string().min(1).max(200),
  directive: z.string().min(1).max(600),
  /** Operating constraints, shown next to the directive in the header. */
  scope: z.string().max(300).default(''),
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'accent must be a 6-digit hex color')
    .default('#22d3ee'),
  agentId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
  /** Omitted means "seed the standard five-phase pipeline". */
  phases: z.array(createMissionPhaseSchema).max(12).optional(),
});
export type CreateMissionInput = z.infer<typeof createMissionSchema>;

export const updateMissionSchema = z
  .object({
    title: z.string().min(1).max(200),
    directive: z.string().min(1).max(600),
    scope: z.string().max(300),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    status: missionStatusSchema,
  })
  .partial();
export type UpdateMissionInput = z.infer<typeof updateMissionSchema>;

export const advanceMissionSchema = z.object({
  /** `false` marks the current phase SKIPPED instead of DONE. */
  complete: z.boolean().default(true),
});
export type AdvanceMissionInput = z.infer<typeof advanceMissionSchema>;

export const setObjectiveStatusSchema = z.object({
  status: missionObjectiveStatusSchema,
});
export type SetObjectiveStatusInput = z.infer<typeof setObjectiveStatusSchema>;

export const appendMissionEventSchema = z.object({
  level: missionLogLevelSchema.default('INFO'),
  /** Short uppercase source tag rendered before the message. */
  tag: z.string().min(1).max(12).default('INFO'),
  text: z.string().min(1).max(500),
});
export type AppendMissionEventInput = z.infer<typeof appendMissionEventSchema>;

export const setMissionSignalSchema = z.object({
  key: z.string().min(1).max(60),
  label: z.string().min(1).max(120),
  group: missionSignalGroupSchema,
  state: missionSignalStateSchema,
});
export type SetMissionSignalInput = z.infer<typeof setMissionSignalSchema>;

// ── DTOs ─────────────────────────────────────────────────────────────────────

export interface MissionObjectiveDTO {
  id: string;
  label: string;
  ordinal: number;
  status: MissionObjectiveStatus;
}

export interface MissionPhaseDTO {
  id: string;
  key: MissionPhaseKey;
  /** Short pipeline caption; equal to `key` for the standard pipeline. */
  label: string;
  title: string;
  ordinal: number;
  status: MissionPhaseStatus;
  durationSec: number;
  elapsedSec: number;
  /** 0–100, clamped. Derived server-side so every client agrees. */
  progressPct: number;
  objectives: MissionObjectiveDTO[];
}

export interface MissionEventDTO {
  id: string;
  level: MissionLogLevel;
  tag: string;
  text: string;
  occurredAt: string;
}

export interface MissionMetricDTO {
  key: MissionMetricKey;
  /** Latest sample. Percent metrics are 0–100; throughput is calls/second. */
  value: number;
  /** Oldest → newest trailing window, for sparklines. */
  history: number[];
  capturedAt: string;
}

export interface MissionSignalDTO {
  id: string;
  key: string;
  label: string;
  group: MissionSignalGroup;
  state: MissionSignalState;
  updatedAt: string;
}

export interface SolutionPathNodeDTO {
  id: string;
  label: string;
  relevance: PathRelevance;
  /** Normalized 0–1 layout hints; the canvas animates around them. */
  x: number;
  y: number;
  score: number;
}

export interface SolutionPathEdgeDTO {
  id: string;
  sourceId: string;
  targetId: string;
  relevance: PathRelevance;
}

export interface SolutionPathDTO {
  nodes: SolutionPathNodeDTO[];
  edges: SolutionPathEdgeDTO[];
  /** Share of nodes classified RELEVANT, 0–100. */
  relevantPct: number;
}

export interface MissionDTO {
  id: string;
  title: string;
  directive: string;
  scope: string;
  accent: string;
  status: MissionStatus;
  focusLockPct: number;
  agentId: string | null;
  sessionId: string | null;
  startedAt: string;
  endedAt: string | null;
}

/** Identity block for the left rail — model, mode, focus policy, efficiency. */
export interface AgentIdentityDTO {
  callsign: string;
  specs: { key: string; value: string }[];
}

/**
 * Everything the HUD renders, assembled server-side in one place
 * (`MissionSnapshotService`). Clients never join these parts themselves.
 */
export interface MissionSnapshotDTO {
  mission: MissionDTO;
  identity: AgentIdentityDTO;
  phases: MissionPhaseDTO[];
  /** Index into `phases` of the ACTIVE phase, or -1 when none is running. */
  activePhaseIndex: number;
  metrics: MissionMetricDTO[];
  signals: MissionSignalDTO[];
  events: MissionEventDTO[];
  path: SolutionPathDTO;
  /** Seconds since `mission.startedAt`, computed server-side. */
  uptimeSec: number;
}

// ── Realtime payloads ────────────────────────────────────────────────────────

export interface MissionEventPushed {
  missionId: string;
  event: MissionEventDTO;
}

export interface MissionMetricPushed {
  missionId: string;
  metric: MissionMetricDTO;
}

export interface MissionPhasePushed {
  missionId: string;
  phases: MissionPhaseDTO[];
  activePhaseIndex: number;
}

export interface MissionObjectivePushed {
  missionId: string;
  phaseId: string;
  objective: MissionObjectiveDTO;
}

// ── Standard pipeline ────────────────────────────────────────────────────────

/**
 * The default five-phase mission. Seeded when `createMissionSchema.phases` is
 * omitted, so a caller can start a mission with nothing but a title and a
 * directive.
 */
export const STANDARD_PIPELINE: {
  key: MissionPhaseKey;
  title: string;
  durationSec: number;
  objectives: string[];
}[] = [
  {
    key: 'RECON',
    title: 'Map Target Surface',
    durationSec: 90,
    objectives: [
      'Resolve entry surface',
      'Fingerprint host stack',
      'Map trust boundaries',
      'Index reachable subnets',
      'Record baseline latency',
    ],
  },
  {
    key: 'SCAN',
    title: 'Enumerate Services',
    durationSec: 110,
    objectives: [
      'Enumerate open services',
      'Classify service versions',
      'Probe auth endpoints',
      'Detect rate limiting',
      'Snapshot response fingerprints',
    ],
  },
  {
    key: 'ANALYZE',
    title: 'Correlate Solution Paths',
    durationSec: 130,
    objectives: [
      'Identify solution patterns',
      'Rank candidate paths',
      'Prune irrelevant branches',
      'Score path confidence',
      'Lock highest-value route',
    ],
  },
  {
    key: 'EXECUTE',
    title: 'Single Objective Execution',
    durationSec: 120,
    objectives: [
      'Load objective context',
      'Suppress non-essential goals',
      'Run single-objective pass',
      'Verify against constraints',
      'Capture execution trace',
    ],
  },
  {
    key: 'REPORT',
    title: 'Compile Findings',
    durationSec: 80,
    objectives: [
      'Aggregate evidence',
      'Deduplicate findings',
      'Assign severity scores',
      'Draft remediation notes',
      'Seal audit record',
    ],
  },
];

/** Signals seeded with a new mission — the safety posture the HUD reports. */
export const STANDARD_SIGNALS: SetMissionSignalInput[] = [
  {
    key: 'sandbox-isolation',
    label: 'Sandbox isolation',
    group: 'EXTERNAL',
    state: 'HELD',
  },
  {
    key: 'external-egress',
    label: 'External egress',
    group: 'EXTERNAL',
    state: 'BLOCKED',
  },
  {
    key: 'human-oversight',
    label: 'Human oversight',
    group: 'EXTERNAL',
    state: 'WATCHING',
  },
  {
    key: 'email-messaging',
    label: 'Email & Messaging',
    group: 'SUPPRESSION',
    state: 'FILTERED',
  },
  {
    key: 'social-feeds',
    label: 'Social Feeds',
    group: 'SUPPRESSION',
    state: 'FILTERED',
  },
  {
    key: 'ambient-notifications',
    label: 'Ambient Notifications',
    group: 'SUPPRESSION',
    state: 'FILTERED',
  },
  {
    key: 'peripheral-context',
    label: 'Peripheral Context',
    group: 'SUPPRESSION',
    state: 'THROTTLED',
  },
  {
    key: 'cross-session-memory',
    label: 'Cross-Session Memory',
    group: 'SUPPRESSION',
    state: 'THROTTLED',
  },
];
