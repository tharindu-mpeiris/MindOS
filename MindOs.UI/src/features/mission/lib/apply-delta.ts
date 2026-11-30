import type {
  Mission,
  MissionEvent,
  MissionMetric,
  MissionObjectivePushed,
  MissionPhasePushed,
  MissionSignal,
  MissionSnapshot,
} from '@/features/mission/types';

/**
 * Folds a pushed delta into the snapshot the HUD is rendering.
 *
 * Pure functions over an immutable snapshot, kept apart from the socket that
 * delivers them. That separation is what makes the interesting cases — an
 * objective for a phase that is not in this snapshot, a log line arriving out
 * of order — testable without a server.
 *
 * Every function returns the original snapshot unchanged when the delta does
 * not apply, so an unrelated frame cannot force a re-render.
 */

/** How many log lines the terminal keeps in memory. */
const TERMINAL_LINE_LIMIT = 50;

/** Replaces the mission header. */
export function applyMissionPatch(
  snapshot: MissionSnapshot,
  mission: Mission,
): MissionSnapshot {
  if (mission.id !== snapshot.mission.id) {
    return snapshot;
  }

  return { ...snapshot, mission };
}

/**
 * Prepends a log line, trimming the oldest.
 *
 * Newest first, matching the order the snapshot arrives in. The cap is what
 * stops a long mission growing the array without limit — the server keeps the
 * history, and the terminal is a live tail.
 */
export function applyMissionEvent(
  snapshot: MissionSnapshot,
  entry: MissionEvent,
): MissionSnapshot {
  // A re-delivered frame would otherwise show the same line twice.
  if (snapshot.events.some((existing) => existing.id === entry.id)) {
    return snapshot;
  }

  return {
    ...snapshot,
    events: [entry, ...snapshot.events].slice(0, TERMINAL_LINE_LIMIT),
  };
}

/** Replaces one gauge, leaving the rest of the row alone. */
export function applyMissionMetric(
  snapshot: MissionSnapshot,
  metric: MissionMetric,
): MissionSnapshot {
  const metrics = snapshot.metrics.map((existing) =>
    existing.key === metric.key ? metric : existing,
  );

  return {
    ...snapshot,
    metrics,

    // The focus gauge is also the header's focus-lock reading, which the
    // identity rail shows. Kept in step here so the two cannot disagree
    // between a push and the next full snapshot.
    mission:
      metric.key === 'FOCUS_INTENSITY'
        ? { ...snapshot.mission, focusLockPct: metric.value }
        : snapshot.mission,
  };
}

/**
 * Replaces the whole pipeline.
 *
 * The server sends every phase rather than the one that changed, because
 * advancing moves two of them and shifts the index — applying those
 * separately would let the HUD paint a frame with no active phase.
 */
export function applyMissionPhases(
  snapshot: MissionSnapshot,
  pushed: MissionPhasePushed,
): MissionSnapshot {
  if (pushed.missionId !== snapshot.mission.id) {
    return snapshot;
  }

  return {
    ...snapshot,
    phases: pushed.phases,
    activePhaseIndex: pushed.activePhaseIndex,
  };
}

/** Replaces one objective inside its phase. */
export function applyMissionObjective(
  snapshot: MissionSnapshot,
  pushed: MissionObjectivePushed,
): MissionSnapshot {
  if (pushed.missionId !== snapshot.mission.id) {
    return snapshot;
  }

  const phase = snapshot.phases.find((candidate) => candidate.id === pushed.phaseId);

  // An objective for a phase this snapshot does not hold, or for an objective
  // it does not know, is left alone rather than inserted: the snapshot is the
  // server's view of the pipeline, and adding a row the server did not send
  // would invent one.
  if (phase === undefined) {
    return snapshot;
  }

  if (!phase.objectives.some((objective) => objective.id === pushed.objective.id)) {
    return snapshot;
  }

  const phases = snapshot.phases.map((candidate) =>
    candidate.id !== pushed.phaseId
      ? candidate
      : {
          ...candidate,
          objectives: candidate.objectives.map((objective) =>
            objective.id === pushed.objective.id ? pushed.objective : objective,
          ),
        },
  );

  return { ...snapshot, phases };
}

/** Replaces a signal, or adds it when the mission has not seen the key before. */
export function applyMissionSignal(
  snapshot: MissionSnapshot,
  signal: MissionSignal,
): MissionSnapshot {
  const exists = snapshot.signals.some((existing) => existing.key === signal.key);

  return {
    ...snapshot,
    signals: exists
      ? snapshot.signals.map((existing) =>
          existing.key === signal.key ? signal : existing,
        )
      : [...snapshot.signals, signal],
  };
}
