import type {
  MissionObjectiveStatus,
  MissionPhaseStatus,
} from '@mindos/shared';

/**
 * The mission pipeline state machine — pure, framework-free, and the only place
 * phase/objective transitions are decided.
 *
 * The service layer asks this module *what should change*, then hands the plan
 * to the repository to persist in one transaction. Keeping the decision and the
 * write separate is what makes the rules unit-testable without a database, and
 * stops "which phase is next" from being re-derived in the controller, the
 * gateway, and the client.
 */

/** Minimal shape the machine needs; the repository record is a superset. */
export interface PhaseLike {
  id: string;
  ordinal: number;
  status: MissionPhaseStatus;
  durationSec: number;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface ObjectiveLike {
  id: string;
  phaseId: string;
  ordinal: number;
  status: MissionObjectiveStatus;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Index of the ACTIVE phase, or -1 when the pipeline is not running. */
export function activePhaseIndex(phases: PhaseLike[]): number {
  return phases.findIndex((p) => p.status === 'ACTIVE');
}

/**
 * Seconds a phase has been running.
 *
 * A finished phase reports the interval it actually took rather than the time
 * since it started, so a completed pipeline does not keep counting upward.
 */
export function elapsedSec(phase: PhaseLike, now: Date): number {
  if (!phase.startedAt) return 0;
  const end = phase.endedAt ?? now;
  return Math.max(0, Math.floor((end.getTime() - phase.startedAt.getTime()) / 1000));
}

/**
 * Progress as a percentage, 0–100.
 *
 * Clamped at both ends: a phase that overruns its nominal budget reads as 100%
 * rather than driving a progress bar past its track, and DONE/SKIPPED always
 * read as complete regardless of timing.
 */
export function progressPct(phase: PhaseLike, now: Date): number {
  if (phase.status === 'DONE' || phase.status === 'SKIPPED') return 100;
  if (phase.status === 'PENDING') return 0;
  if (phase.durationSec <= 0) return 0;
  return Math.round(clamp((elapsedSec(phase, now) / phase.durationSec) * 100, 0, 100));
}

/** A persistence-ready description of one phase transition. */
export interface PhaseTransition {
  phaseId: string;
  status: MissionPhaseStatus;
  startedAt?: Date;
  endedAt?: Date;
}

export interface AdvancePlan {
  phases: PhaseTransition[];
  /** Objectives left QUEUED in the closed phase are resolved, not abandoned. */
  objectives: { objectiveId: string; status: MissionObjectiveStatus; endedAt: Date }[];
  /** Id of the phase that became ACTIVE, or null when the pipeline finished. */
  nextPhaseId: string | null;
  /** True when the closed phase was the last one. */
  missionCompleted: boolean;
}

/**
 * Decide what changes when a mission advances.
 *
 * Called with the pipeline in any state:
 *  - nothing ACTIVE yet → start the first PENDING phase
 *  - a phase ACTIVE → close it (DONE, or SKIPPED when `complete` is false) and
 *    start the next PENDING one
 *  - no PENDING phase left → the mission is complete
 *
 * Objectives still QUEUED or RUNNING in a closed phase inherit the phase's
 * outcome. Leaving them QUEUED forever would make the HUD's "3 / 5 COMPLETE"
 * counter permanently wrong for every past phase.
 */
export function planAdvance(
  phases: PhaseLike[],
  objectives: ObjectiveLike[],
  options: { complete: boolean; now: Date },
): AdvancePlan {
  const { complete, now } = options;
  const ordered = [...phases].sort((a, b) => a.ordinal - b.ordinal);

  const plan: AdvancePlan = {
    phases: [],
    objectives: [],
    nextPhaseId: null,
    missionCompleted: false,
  };
  if (ordered.length === 0) return plan;

  const current = ordered.find((p) => p.status === 'ACTIVE') ?? null;

  if (current) {
    const closedStatus: MissionPhaseStatus = complete ? 'DONE' : 'SKIPPED';
    plan.phases.push({
      phaseId: current.id,
      status: closedStatus,
      // A phase closed without ever having been started still needs a startedAt,
      // otherwise elapsedSec reports 0 and the pipeline bar snaps backwards.
      ...(current.startedAt ? {} : { startedAt: now }),
      endedAt: now,
    });

    const resolved: MissionObjectiveStatus = complete ? 'DONE' : 'FAILED';
    for (const objective of objectives) {
      if (objective.phaseId !== current.id) continue;
      if (objective.status === 'DONE' || objective.status === 'FAILED') continue;
      plan.objectives.push({
        objectiveId: objective.id,
        status: resolved,
        endedAt: now,
      });
    }
  }

  const next = ordered.find(
    (p) => p.status === 'PENDING' && (!current || p.ordinal > current.ordinal),
  );

  if (next) {
    plan.phases.push({ phaseId: next.id, status: 'ACTIVE', startedAt: now });
    plan.nextPhaseId = next.id;
  } else {
    plan.missionCompleted = true;
  }

  return plan;
}

/**
 * The objective the HUD should mark as "up next" within a phase: the first
 * RUNNING one, or failing that the first QUEUED one.
 */
export function currentObjectiveId(
  objectives: ObjectiveLike[],
  phaseId: string,
): string | null {
  const inPhase = objectives
    .filter((o) => o.phaseId === phaseId)
    .sort((a, b) => a.ordinal - b.ordinal);
  const running = inPhase.find((o) => o.status === 'RUNNING');
  if (running) return running.id;
  return inPhase.find((o) => o.status === 'QUEUED')?.id ?? null;
}

/** How many objectives in a phase have reached a terminal status. */
export function completedCount(
  objectives: ObjectiveLike[],
  phaseId: string,
): number {
  return objectives.filter((o) => o.phaseId === phaseId && o.status === 'DONE')
    .length;
}
