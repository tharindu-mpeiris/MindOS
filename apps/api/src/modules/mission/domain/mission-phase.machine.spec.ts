import {
  activePhaseIndex,
  completedCount,
  currentObjectiveId,
  elapsedSec,
  planAdvance,
  progressPct,
  type ObjectiveLike,
  type PhaseLike,
} from './mission-phase.machine';

const NOW = new Date('2026-08-06T12:00:00.000Z');

function phase(over: Partial<PhaseLike> & { id: string; ordinal: number }): PhaseLike {
  return {
    status: 'PENDING',
    durationSec: 60,
    startedAt: null,
    endedAt: null,
    ...over,
  };
}

function objective(
  over: Partial<ObjectiveLike> & { id: string; phaseId: string; ordinal: number },
): ObjectiveLike {
  return { status: 'QUEUED', ...over };
}

describe('activePhaseIndex', () => {
  it('returns -1 when nothing is running', () => {
    expect(activePhaseIndex([phase({ id: 'a', ordinal: 0 })])).toBe(-1);
  });

  it('finds the ACTIVE phase', () => {
    const phases = [
      phase({ id: 'a', ordinal: 0, status: 'DONE' }),
      phase({ id: 'b', ordinal: 1, status: 'ACTIVE' }),
    ];
    expect(activePhaseIndex(phases)).toBe(1);
  });
});

describe('elapsedSec', () => {
  it('is zero for a phase that never started', () => {
    expect(elapsedSec(phase({ id: 'a', ordinal: 0 }), NOW)).toBe(0);
  });

  it('measures to `now` while running', () => {
    const started = new Date(NOW.getTime() - 30_000);
    expect(
      elapsedSec(phase({ id: 'a', ordinal: 0, status: 'ACTIVE', startedAt: started }), NOW),
    ).toBe(30);
  });

  it('freezes at the end time once finished, rather than counting on', () => {
    const started = new Date(NOW.getTime() - 300_000);
    const ended = new Date(NOW.getTime() - 240_000);
    const finished = phase({
      id: 'a',
      ordinal: 0,
      status: 'DONE',
      startedAt: started,
      endedAt: ended,
    });
    expect(elapsedSec(finished, NOW)).toBe(60);
  });
});

describe('progressPct', () => {
  it('clamps an overrunning phase to 100 rather than overflowing the track', () => {
    const started = new Date(NOW.getTime() - 600_000);
    const running = phase({
      id: 'a',
      ordinal: 0,
      status: 'ACTIVE',
      durationSec: 60,
      startedAt: started,
    });
    expect(progressPct(running, NOW)).toBe(100);
  });

  it('reports finished phases as complete regardless of timing', () => {
    expect(progressPct(phase({ id: 'a', ordinal: 0, status: 'DONE' }), NOW)).toBe(100);
    expect(progressPct(phase({ id: 'a', ordinal: 0, status: 'SKIPPED' }), NOW)).toBe(100);
  });

  it('reports a pending phase as zero', () => {
    expect(progressPct(phase({ id: 'a', ordinal: 0 }), NOW)).toBe(0);
  });

  it('survives a zero-length budget without dividing by zero', () => {
    const running = phase({
      id: 'a',
      ordinal: 0,
      status: 'ACTIVE',
      durationSec: 0,
      startedAt: NOW,
    });
    expect(progressPct(running, NOW)).toBe(0);
  });
});

describe('planAdvance', () => {
  it('starts the first phase when nothing is active yet', () => {
    const phases = [phase({ id: 'a', ordinal: 0 }), phase({ id: 'b', ordinal: 1 })];
    const plan = planAdvance(phases, [], { complete: true, now: NOW });

    expect(plan.nextPhaseId).toBe('a');
    expect(plan.missionCompleted).toBe(false);
    expect(plan.phases).toEqual([
      { phaseId: 'a', status: 'ACTIVE', startedAt: NOW },
    ]);
  });

  it('closes the active phase and starts the next', () => {
    const phases = [
      phase({ id: 'a', ordinal: 0, status: 'ACTIVE', startedAt: NOW }),
      phase({ id: 'b', ordinal: 1 }),
    ];
    const plan = planAdvance(phases, [], { complete: true, now: NOW });

    expect(plan.phases[0]).toMatchObject({ phaseId: 'a', status: 'DONE', endedAt: NOW });
    expect(plan.phases[1]).toMatchObject({ phaseId: 'b', status: 'ACTIVE' });
    expect(plan.nextPhaseId).toBe('b');
  });

  it('marks the phase SKIPPED and its objectives FAILED when not completing', () => {
    const phases = [phase({ id: 'a', ordinal: 0, status: 'ACTIVE', startedAt: NOW })];
    const objectives = [objective({ id: 'o1', phaseId: 'a', ordinal: 0 })];
    const plan = planAdvance(phases, objectives, { complete: false, now: NOW });

    expect(plan.phases[0]).toMatchObject({ status: 'SKIPPED' });
    expect(plan.objectives).toEqual([
      { objectiveId: 'o1', status: 'FAILED', endedAt: NOW },
    ]);
  });

  it('resolves every unfinished objective in the closed phase', () => {
    const phases = [phase({ id: 'a', ordinal: 0, status: 'ACTIVE', startedAt: NOW })];
    const objectives = [
      objective({ id: 'o1', phaseId: 'a', ordinal: 0, status: 'DONE' }),
      objective({ id: 'o2', phaseId: 'a', ordinal: 1, status: 'RUNNING' }),
      objective({ id: 'o3', phaseId: 'a', ordinal: 2 }),
      // Belongs to another phase — must not be touched.
      objective({ id: 'o4', phaseId: 'b', ordinal: 0 }),
    ];
    const plan = planAdvance(phases, objectives, { complete: true, now: NOW });

    expect(plan.objectives.map((o) => o.objectiveId)).toEqual(['o2', 'o3']);
  });

  it('completes the mission when no PENDING phase remains', () => {
    const phases = [
      phase({ id: 'a', ordinal: 0, status: 'DONE' }),
      phase({ id: 'b', ordinal: 1, status: 'ACTIVE', startedAt: NOW }),
    ];
    const plan = planAdvance(phases, [], { complete: true, now: NOW });

    expect(plan.missionCompleted).toBe(true);
    expect(plan.nextPhaseId).toBeNull();
  });

  it('never walks backwards to an earlier PENDING phase', () => {
    // An earlier phase left PENDING (e.g. created out of order) must not be
    // picked up again after a later one is already running.
    const phases = [
      phase({ id: 'a', ordinal: 0 }),
      phase({ id: 'b', ordinal: 1, status: 'ACTIVE', startedAt: NOW }),
      phase({ id: 'c', ordinal: 2 }),
    ];
    const plan = planAdvance(phases, [], { complete: true, now: NOW });

    expect(plan.nextPhaseId).toBe('c');
  });

  it('stamps a startedAt on a phase closed without ever starting', () => {
    const phases = [phase({ id: 'a', ordinal: 0, status: 'ACTIVE' })];
    const plan = planAdvance(phases, [], { complete: true, now: NOW });

    expect(plan.phases[0]).toMatchObject({ startedAt: NOW, endedAt: NOW });
  });

  it('is a no-op on an empty pipeline', () => {
    const plan = planAdvance([], [], { complete: true, now: NOW });
    expect(plan).toEqual({
      phases: [],
      objectives: [],
      nextPhaseId: null,
      missionCompleted: false,
    });
  });

  it('respects ordinal order, not array order', () => {
    const phases = [
      phase({ id: 'b', ordinal: 1 }),
      phase({ id: 'a', ordinal: 0 }),
    ];
    expect(planAdvance(phases, [], { complete: true, now: NOW }).nextPhaseId).toBe('a');
  });
});

describe('currentObjectiveId', () => {
  const objectives = [
    objective({ id: 'o1', phaseId: 'a', ordinal: 0, status: 'DONE' }),
    objective({ id: 'o2', phaseId: 'a', ordinal: 1 }),
    objective({ id: 'o3', phaseId: 'a', ordinal: 2 }),
  ];

  it('falls through to the first QUEUED objective', () => {
    expect(currentObjectiveId(objectives, 'a')).toBe('o2');
  });

  it('prefers a RUNNING objective over a queued one', () => {
    const running = [
      ...objectives,
      objective({ id: 'o4', phaseId: 'a', ordinal: 3, status: 'RUNNING' }),
    ];
    expect(currentObjectiveId(running, 'a')).toBe('o4');
  });

  it('returns null when the phase has nothing left', () => {
    expect(currentObjectiveId([], 'a')).toBeNull();
  });
});

describe('completedCount', () => {
  it('counts only DONE objectives in the given phase', () => {
    const objectives = [
      objective({ id: 'o1', phaseId: 'a', ordinal: 0, status: 'DONE' }),
      objective({ id: 'o2', phaseId: 'a', ordinal: 1, status: 'FAILED' }),
      objective({ id: 'o3', phaseId: 'b', ordinal: 0, status: 'DONE' }),
    ];
    expect(completedCount(objectives, 'a')).toBe(1);
  });
});
