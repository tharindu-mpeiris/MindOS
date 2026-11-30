import {
  STANDARD_PIPELINE,
  STANDARD_SIGNALS,
  type MissionMetricDTO,
  type MissionPhaseDTO,
  type MissionSnapshotDTO,
  type SolutionPathDTO,
} from '@mindos/shared';

/**
 * A representative mission snapshot.
 *
 * Built from the same `STANDARD_PIPELINE` and `STANDARD_SIGNALS` the API seeds,
 * so the fixture cannot drift from the real shape: adding a phase server-side
 * changes this too. Used by the delta reducer tests, and by anything that needs
 * to render the HUD without a backend.
 *
 * Deterministic on purpose — no `Date.now()`, no randomness — so a test that
 * fails does so for a reason.
 */

const EPOCH = new Date('2026-08-06T12:00:00.000Z');

function at(offsetSec: number): string {
  return new Date(EPOCH.getTime() + offsetSec * 1000).toISOString();
}

/** Third phase running, first two complete — the most information-dense state. */
const ACTIVE_INDEX = 2;

const phases: MissionPhaseDTO[] = STANDARD_PIPELINE.map((phase, index) => {
  const status =
    index < ACTIVE_INDEX ? 'DONE' : index === ACTIVE_INDEX ? 'ACTIVE' : 'PENDING';
  return {
    id: `phase-${index}`,
    key: phase.key,
    label: phase.key,
    title: phase.title,
    ordinal: index,
    status,
    durationSec: phase.durationSec,
    elapsedSec: status === 'ACTIVE' ? 52 : status === 'DONE' ? phase.durationSec : 0,
    progressPct: status === 'DONE' ? 100 : status === 'ACTIVE' ? 40 : 0,
    objectives: phase.objectives.map((label, objectiveIndex) => ({
      id: `phase-${index}-obj-${objectiveIndex}`,
      label,
      ordinal: objectiveIndex,
      status:
        status === 'DONE'
          ? 'DONE'
          : status === 'PENDING'
            ? 'QUEUED'
            : objectiveIndex < 2
              ? 'DONE'
              : objectiveIndex === 2
                ? 'RUNNING'
                : 'QUEUED',
    })),
  };
});

const metrics: MissionMetricDTO[] = [
  { key: 'FOCUS_INTENSITY', value: 96, history: wave(96, 4, 40), capturedAt: at(300) },
  { key: 'PATH_CONFIDENCE', value: 74, history: wave(70, 8, 40), capturedAt: at(300) },
  { key: 'TOOL_THROUGHPUT', value: 3.4, history: wave(4, 3, 40), capturedAt: at(300) },
  { key: 'HEARTBEAT', value: 71, history: wave(64, 22, 26), capturedAt: at(300) },
];

const path: SolutionPathDTO = (() => {
  const nodes = phases.flatMap((phase, phaseIndex) =>
    phase.objectives.map((objective, objectiveIndex) => ({
      id: `${objective.id}-node`,
      label: objective.label,
      relevance:
        objective.status === 'DONE'
          ? ('RELEVANT' as const)
          : objective.status === 'FAILED'
            ? ('PRUNED' as const)
            : ('EXPLORING' as const),
      x: 0.1 + (phaseIndex / (phases.length - 1)) * 0.8,
      y: 0.12 + (objectiveIndex / (phase.objectives.length - 1)) * 0.76,
      score: objective.status === 'DONE' ? 1 : 0.5,
    })),
  );

  const edges = nodes.slice(1).map((node, index) => ({
    id: `edge-${index}`,
    sourceId: nodes[index]!.id,
    targetId: node.id,
    relevance: node.relevance,
  }));

  const relevant = nodes.filter((n) => n.relevance === 'RELEVANT').length;
  return {
    nodes,
    edges,
    relevantPct: Math.round((relevant / nodes.length) * 1000) / 10,
  };
})();

export const MISSION_FIXTURE: MissionSnapshotDTO = {
  mission: {
    id: 'mission-fixture',
    title: 'Correlate Solution Paths',
    directive:
      'Correlate solution paths — scope: isolated sandbox, no data exfiltration',
    scope: 'SYSTEM STATUS: OPERATIONAL',
    accent: '#22d3ee',
    status: 'RUNNING',
    focusLockPct: 96,
    agentId: 'agent-fixture',
    sessionId: null,
    startedAt: at(-3721),
    endedAt: null,
  },
  identity: {
    callsign: 'AB-2X',
    specs: [
      { key: 'Model', value: 'gemini-2.5-flash' },
      { key: 'Mode', value: 'Assistant' },
      { key: 'Focus', value: 'Single Objective' },
      { key: 'Efficiency', value: '97.4%' },
      { key: 'Confidence', value: '74%' },
    ],
  },
  phases,
  activePhaseIndex: ACTIVE_INDEX,
  metrics,
  signals: STANDARD_SIGNALS.map((signal, index) => ({
    id: `signal-${index}`,
    key: signal.key,
    label: signal.label,
    group: signal.group,
    state: signal.state,
    updatedAt: at(120),
  })),
  events: [
    { id: 'e1', level: 'OK', tag: 'INIT', text: 'mission armed · 5 phases queued', occurredAt: at(0) },
    { id: 'e2', level: 'RUN', tag: 'PHASE', text: 'recon phase engaged — map target surface', occurredAt: at(4) },
    { id: 'e3', level: 'OK', tag: 'OBJ', text: 'resolve entry surface → done', occurredAt: at(21) },
    { id: 'e4', level: 'INFO', tag: 'TOOL', text: 'graph.query returned 18 nodes in 240ms', occurredAt: at(38) },
    { id: 'e5', level: 'RUN', tag: 'PHASE', text: 'scan phase engaged — enumerate services', occurredAt: at(94) },
    { id: 'e6', level: 'WARN', tag: 'SIGNAL', text: 'peripheral context → throttled', occurredAt: at(133) },
    { id: 'e7', level: 'OK', tag: 'OBJ', text: 'classify service versions → done', occurredAt: at(178) },
    { id: 'e8', level: 'RUN', tag: 'PHASE', text: 'analyze phase engaged — correlate solution paths', occurredAt: at(205) },
    { id: 'e9', level: 'OK', tag: 'OBJ', text: 'identify solution patterns → done', occurredAt: at(240) },
    { id: 'e10', level: 'RUN', tag: 'OBJ', text: 'prune irrelevant branches → running', occurredAt: at(281) },
  ],
  path,
  uptimeSec: 3721,
};

/** A smooth, deterministic series — a sparkline needs shape, not noise. */
function wave(center: number, amplitude: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) =>
    Math.round(center + Math.sin(i / 3) * amplitude),
  );
}
