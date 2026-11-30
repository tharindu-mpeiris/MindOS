import type { MissionEventDTO, MissionMetricDTO } from '@mindos/shared';
import {
  applyMissionEvent,
  applyMissionMetric,
  applyMissionObjective,
  applyMissionPatch,
  applyMissionPhase,
  CLIENT_EVENT_LIMIT,
} from './apply-delta';
import { MISSION_FIXTURE } from './mission.fixture';

const MISSION_ID = MISSION_FIXTURE.mission.id;

function event(id: string): MissionEventDTO {
  return {
    id,
    level: 'INFO',
    tag: 'TEST',
    text: `line ${id}`,
    occurredAt: '2026-08-06T12:10:00.000Z',
  };
}

describe('delta reducers', () => {
  it('ignore a delta for a different mission', () => {
    const result = applyMissionEvent(MISSION_FIXTURE, {
      missionId: 'some-other-mission',
      event: event('x'),
    });
    expect(result).toBe(MISSION_FIXTURE);
  });

  it('ignore a delta when no snapshot is loaded', () => {
    expect(
      applyMissionEvent(null, { missionId: MISSION_ID, event: event('x') }),
    ).toBeNull();
  });

  it('never mutate the snapshot in place', () => {
    const before = MISSION_FIXTURE.events.length;
    applyMissionEvent(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      event: event('new'),
    });
    expect(MISSION_FIXTURE.events).toHaveLength(before);
  });
});

describe('applyMissionEvent', () => {
  it('appends a new line', () => {
    const result = applyMissionEvent(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      event: event('new'),
    });
    expect(result?.events.at(-1)?.id).toBe('new');
  });

  it('drops a replayed line rather than showing it twice', () => {
    const existing = MISSION_FIXTURE.events[0]!;
    const result = applyMissionEvent(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      event: existing,
    });
    expect(result).toBe(MISSION_FIXTURE);
  });

  it('caps the log so a long-lived tab does not grow without bound', () => {
    let snapshot = MISSION_FIXTURE;
    for (let i = 0; i < CLIENT_EVENT_LIMIT + 20; i += 1) {
      snapshot = applyMissionEvent(snapshot, {
        missionId: MISSION_ID,
        event: event(`gen-${i}`),
      })!;
    }
    expect(snapshot.events).toHaveLength(CLIENT_EVENT_LIMIT);
    // The cap must drop the oldest, not the newest.
    expect(snapshot.events.at(-1)?.id).toBe(`gen-${CLIENT_EVENT_LIMIT + 19}`);
  });
});

describe('applyMissionMetric', () => {
  const sample: MissionMetricDTO = {
    key: 'PATH_CONFIDENCE',
    value: 88,
    history: [80, 84, 88],
    capturedAt: '2026-08-06T12:10:00.000Z',
  };

  it('replaces the existing sample for that key', () => {
    const result = applyMissionMetric(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      metric: sample,
    });
    expect(result?.metrics.filter((m) => m.key === 'PATH_CONFIDENCE')).toEqual([
      sample,
    ]);
    expect(result?.metrics).toHaveLength(MISSION_FIXTURE.metrics.length);
  });

  it('adds a key the snapshot did not carry', () => {
    const trimmed = {
      ...MISSION_FIXTURE,
      metrics: MISSION_FIXTURE.metrics.filter(
        (m) => m.key !== 'PATH_CONFIDENCE',
      ),
    };
    const result = applyMissionMetric(trimmed, {
      missionId: MISSION_ID,
      metric: sample,
    });
    expect(result?.metrics).toHaveLength(MISSION_FIXTURE.metrics.length);
  });
});

describe('applyMissionPhase', () => {
  it('replaces the pipeline and the active index together', () => {
    const result = applyMissionPhase(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      phases: MISSION_FIXTURE.phases,
      activePhaseIndex: 3,
    });
    expect(result?.activePhaseIndex).toBe(3);
  });
});

describe('applyMissionObjective', () => {
  const phase = MISSION_FIXTURE.phases[2]!;
  const objective = phase.objectives[2]!;

  it('updates one objective inside its phase', () => {
    const result = applyMissionObjective(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      phaseId: phase.id,
      objective: { ...objective, status: 'DONE' },
    });
    expect(result?.phases[2]?.objectives[2]?.status).toBe('DONE');
  });

  it('leaves other phases untouched', () => {
    const result = applyMissionObjective(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      phaseId: phase.id,
      objective: { ...objective, status: 'DONE' },
    });
    expect(result?.phases[0]).toBe(MISSION_FIXTURE.phases[0]);
  });

  it('is a no-op for a phase id the snapshot does not have', () => {
    const result = applyMissionObjective(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      phaseId: 'phase-missing',
      objective: { ...objective, status: 'DONE' },
    });
    expect(result?.phases[2]?.objectives[2]?.status).toBe(objective.status);
  });
});

describe('applyMissionPatch', () => {
  it('swaps the mission header without disturbing telemetry', () => {
    const result = applyMissionPatch(MISSION_FIXTURE, {
      missionId: MISSION_ID,
      mission: { ...MISSION_FIXTURE.mission, status: 'PAUSED' },
    });
    expect(result?.mission.status).toBe('PAUSED');
    expect(result?.events).toBe(MISSION_FIXTURE.events);
  });
});
