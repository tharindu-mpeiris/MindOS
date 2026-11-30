import type {
  MissionDTO,
  MissionEventPushed,
  MissionMetricPushed,
  MissionObjectivePushed,
  MissionPhasePushed,
  MissionSnapshotDTO,
} from '@mindos/shared';

/**
 * How many log lines the client keeps. Matches the server's snapshot limit, so
 * a socket-fed session and a freshly refetched one hold the same window — an
 * unbounded array here would grow for as long as the tab stays open.
 */
export const CLIENT_EVENT_LIMIT = 60;

/**
 * Applying a socket delta to the cached snapshot.
 *
 * Pure and exported one function per event so each can be reasoned about (and
 * tested) in isolation, rather than living inside a `socket.on` callback where
 * the only way to exercise it is to run a browser.
 *
 * Every function returns the snapshot unchanged when the delta is not for the
 * mission on screen. Two missions can be running at once and both fan out to
 * the same user room, so that guard is load-bearing, not defensive padding.
 */

export function applyMissionPatch(
  snapshot: MissionSnapshotDTO | null,
  payload: { missionId: string; mission: MissionDTO },
): MissionSnapshotDTO | null {
  if (!isForCurrent(snapshot, payload.missionId)) return snapshot;
  return { ...snapshot, mission: payload.mission };
}

export function applyMissionEvent(
  snapshot: MissionSnapshotDTO | null,
  payload: MissionEventPushed,
): MissionSnapshotDTO | null {
  if (!isForCurrent(snapshot, payload.missionId)) return snapshot;
  // A reconnect can replay a line that is already in the snapshot; keying by id
  // rather than appending blindly stops it showing twice.
  if (snapshot.events.some((event) => event.id === payload.event.id)) {
    return snapshot;
  }
  return {
    ...snapshot,
    events: [...snapshot.events, payload.event].slice(-CLIENT_EVENT_LIMIT),
  };
}

export function applyMissionMetric(
  snapshot: MissionSnapshotDTO | null,
  payload: MissionMetricPushed,
): MissionSnapshotDTO | null {
  if (!isForCurrent(snapshot, payload.missionId)) return snapshot;
  const exists = snapshot.metrics.some((m) => m.key === payload.metric.key);
  return {
    ...snapshot,
    metrics: exists
      ? snapshot.metrics.map((m) =>
          m.key === payload.metric.key ? payload.metric : m,
        )
      : [...snapshot.metrics, payload.metric],
  };
}

export function applyMissionPhase(
  snapshot: MissionSnapshotDTO | null,
  payload: MissionPhasePushed,
): MissionSnapshotDTO | null {
  if (!isForCurrent(snapshot, payload.missionId)) return snapshot;
  return {
    ...snapshot,
    phases: payload.phases,
    activePhaseIndex: payload.activePhaseIndex,
  };
}

export function applyMissionObjective(
  snapshot: MissionSnapshotDTO | null,
  payload: MissionObjectivePushed,
): MissionSnapshotDTO | null {
  if (!isForCurrent(snapshot, payload.missionId)) return snapshot;
  return {
    ...snapshot,
    phases: snapshot.phases.map((phase) =>
      phase.id !== payload.phaseId
        ? phase
        : {
            ...phase,
            objectives: phase.objectives.map((objective) =>
              objective.id === payload.objective.id
                ? payload.objective
                : objective,
            ),
          },
    ),
  };
}

function isForCurrent(
  snapshot: MissionSnapshotDTO | null,
  missionId: string,
): snapshot is MissionSnapshotDTO {
  return snapshot !== null && snapshot.mission.id === missionId;
}
