import {
  METRIC_META,
  type MissionDTO,
  type MissionEventDTO,
  type MissionMetricDTO,
  type MissionMetricKey,
  type MissionObjectiveDTO,
  type MissionPhaseDTO,
  type MissionSignalDTO,
  type SolutionPathDTO,
} from '@mindos/shared';
import { progressPct, elapsedSec } from '../domain/mission-phase.machine';
import { relevantPct } from '../domain/telemetry.projection';
import type {
  MissionEventRecord,
  MissionMetricRecord,
  MissionObjectiveRecord,
  MissionPathEdgeRecord,
  MissionPathNodeRecord,
  MissionPhaseRecord,
  MissionRecord,
  MissionSignalRecord,
} from './ports/mission.repository.port';

/**
 * Record → DTO mapping, defined once.
 *
 * Both the read path (`MissionSnapshotService`) and the write path
 * (`MissionService`, which pushes deltas over the socket) serialize the same
 * entities. Two copies of this mapping would eventually disagree about a date
 * format or a derived percentage, and the HUD would flicker between them on
 * every socket message.
 */

export function toMissionDTO(m: MissionRecord): MissionDTO {
  return {
    id: m.id,
    title: m.title,
    directive: m.directive,
    scope: m.scope,
    accent: m.accent,
    status: m.status,
    focusLockPct: m.focusLockPct,
    agentId: m.agentId,
    sessionId: m.sessionId,
    startedAt: m.startedAt.toISOString(),
    endedAt: m.endedAt?.toISOString() ?? null,
  };
}

export function toObjectiveDTO(o: MissionObjectiveRecord): MissionObjectiveDTO {
  return { id: o.id, label: o.label, ordinal: o.ordinal, status: o.status };
}

export function toPhaseDTO(
  phase: MissionPhaseRecord,
  objectives: MissionObjectiveRecord[],
  now: Date,
): MissionPhaseDTO {
  return {
    id: phase.id,
    key: phase.key,
    label: phase.label,
    title: phase.title,
    ordinal: phase.ordinal,
    status: phase.status,
    durationSec: phase.durationSec,
    elapsedSec: elapsedSec(phase, now),
    progressPct: progressPct(phase, now),
    objectives: objectives
      .filter((o) => o.phaseId === phase.id)
      .sort((a, b) => a.ordinal - b.ordinal)
      .map(toObjectiveDTO),
  };
}

export function toPhaseDTOs(
  phases: MissionPhaseRecord[],
  objectives: MissionObjectiveRecord[],
  now: Date,
): MissionPhaseDTO[] {
  return [...phases]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((p) => toPhaseDTO(p, objectives, now));
}

export function toEventDTO(e: MissionEventRecord): MissionEventDTO {
  return {
    id: e.id,
    level: e.level,
    tag: e.tag,
    text: e.text,
    occurredAt: e.occurredAt.toISOString(),
  };
}

export function toSignalDTO(s: MissionSignalRecord): MissionSignalDTO {
  return {
    id: s.id,
    key: s.key,
    label: s.label,
    group: s.group,
    state: s.state,
    updatedAt: s.updatedAt.toISOString(),
  };
}

/**
 * Collapse a metric time series into one DTO per key.
 *
 * `history` runs oldest → newest so a sparkline can render it directly; the
 * repository returns newest-first because that is what the descending index
 * serves efficiently. Reversing here keeps the query fast *and* the client
 * dumb, instead of making every consumer remember the ordering.
 */
export function toMetricDTOs(
  samples: MissionMetricRecord[],
  keys: readonly MissionMetricKey[],
): MissionMetricDTO[] {
  return keys.map((key) => {
    const forKey = samples.filter((s) => s.key === key);
    const newestFirst = [...forKey].sort(
      (a, b) => b.capturedAt.getTime() - a.capturedAt.getTime(),
    );
    const latest = newestFirst[0];
    return {
      key,
      value: latest?.value ?? 0,
      history: [...newestFirst].reverse().map((s) => s.value),
      capturedAt: (latest?.capturedAt ?? new Date(0)).toISOString(),
    };
  });
}

/** Build one metric DTO from a fresh sample plus the history already loaded. */
export function toMetricDTO(
  record: MissionMetricRecord,
  history: number[],
): MissionMetricDTO {
  return {
    key: record.key,
    value: record.value,
    history,
    capturedAt: record.capturedAt.toISOString(),
  };
}

export function toPathDTO(
  nodes: MissionPathNodeRecord[],
  edges: MissionPathEdgeRecord[],
): SolutionPathDTO {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      label: n.label,
      relevance: n.relevance,
      x: n.x,
      y: n.y,
      score: n.score,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      sourceId: e.sourceId,
      targetId: e.targetId,
      relevance: e.relevance,
    })),
    relevantPct: relevantPct(
      nodes.filter((n) => n.relevance === 'RELEVANT').length,
      nodes.length,
    ),
  };
}

/** Gauge display label, kept beside the metric definition in shared. */
export function metricLabel(key: MissionMetricKey): string {
  return METRIC_META[key].label;
}
