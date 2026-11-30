import {
  matchScore,
  useVoiceAction,
  useVoiceContext,
  type VoiceActionResult,
} from '@/features/voice';
import { ApiError } from '@/lib/api-error';
import type { CreateMissionInput } from '@/features/mission/api/mission.api';
import type {
  MissionObjectiveStatus,
  MissionSnapshot,
  MissionStatus,
} from '@/features/mission/types';

/** The mission operations voice can drive, supplied by the container's mutations. */
export interface MissionVoiceOperations {
  create(input: CreateMissionInput): Promise<unknown>;
  advance(complete: boolean): Promise<unknown>;
  setObjective(objectiveId: string, status: MissionObjectiveStatus): Promise<unknown>;
  setStatus(status: Exclude<MissionStatus, 'PLANNED' | 'COMPLETED'>): Promise<unknown>;
  signOut(): Promise<unknown>;
}

const OBJECTIVE_STATUSES: Readonly<Record<string, MissionObjectiveStatus>> = {
  done: 'DONE',
  complete: 'DONE',
  completed: 'DONE',
  finished: 'DONE',
  queued: 'QUEUED',
  todo: 'QUEUED',
  undone: 'QUEUED',
  pending: 'QUEUED',
  running: 'RUNNING',
  started: 'RUNNING',
  'in progress': 'RUNNING',
  failed: 'FAILED',
  blocked: 'FAILED',
};

const ORDINALS: Readonly<Record<string, number>> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
};

/**
 * Gives voice the mission feature: plain-language state for grounding, and
 * typed operations for everything the HUD can do.
 *
 * Operations resolve their arguments against live data — "the second one",
 * "map the routes", "next" — rather than asking the model to find the right
 * checkbox, which is where pure click-driving loses accuracy. Each one goes
 * through the same mutation the HUD's own controls use.
 */
export function useMissionVoice(
  snapshot: MissionSnapshot | undefined,
  operations: MissionVoiceOperations,
): void {
  const mission = snapshot?.mission;
  const activePhase =
    snapshot === undefined ? undefined : snapshot.phases[snapshot.activePhaseIndex];
  const hasMission = mission !== undefined;
  const isRunning = mission?.status === 'RUNNING';
  const isPaused = mission?.status === 'PAUSED';

  useVoiceContext('mission', describeMission(snapshot));

  useVoiceAction(
    {
      name: 'mission.create',
      description:
        'Start a new mission. Ask the user for a short title and what it should achieve if they have not said.',
      params: {
        title: 'short name, under 200 characters',
        directive: 'what the mission is to achieve',
      },
      run: async (args) => {
        const title = text(args.title);
        const directive = text(args.directive);

        if (title === '' || directive === '') {
          return {
            ok: false,
            message:
              'A mission needs both a title and a directive. Ask the user for the missing one.',
          };
        }

        return attempt(
          () => operations.create({ title, directive }),
          `Started the mission "${title}".`,
        );
      },
    },
    !hasMission,
  );

  useVoiceAction(
    {
      name: 'mission.advance',
      description: 'Close the current phase and open the next one.',
      params: { skip: 'true to mark the current phase skipped instead of done (default false)' },
      run: (args) => {
        const skip = args.skip === true || args.skip === 'true';
        const label = activePhase?.label ?? 'the current phase';

        return attempt(
          () => operations.advance(!skip),
          skip ? `Skipped ${label}.` : `Finished ${label} and moved on.`,
        );
      },
    },
    isRunning && activePhase !== undefined,
  );

  useVoiceAction(
    {
      name: 'mission.set_objective',
      description: 'Change one objective of the current phase.',
      params: {
        objective: 'its label, its number ("2", "second"), or "next" for the first one not done',
        status: 'done, queued, running or failed',
      },
      run: (args) => {
        const objectives = activePhase?.objectives ?? [];
        const target = resolveObjective(objectives, text(args.objective));
        const status = OBJECTIVE_STATUSES[text(args.status).toLowerCase()];

        if (target === undefined) {
          const names = objectives
            .map((objective, index) => `${String(index + 1)}. ${objective.label}`)
            .join('; ');
          return Promise.resolve({
            ok: false,
            message: `No objective matches. The objectives are: ${names}.`,
          });
        }

        if (status === undefined) {
          return Promise.resolve({
            ok: false,
            message: 'Say whether it is done, queued, running or failed.',
          });
        }

        return attempt(
          () => operations.setObjective(target.id, status),
          `Marked "${target.label}" ${status.toLowerCase()}.`,
        );
      },
    },
    hasMission && activePhase !== undefined,
  );

  useVoiceAction(
    {
      name: 'mission.pause',
      description: 'Pause the running mission.',
      run: () => attempt(() => operations.setStatus('PAUSED'), 'Paused the mission.'),
    },
    isRunning,
  );

  useVoiceAction(
    {
      name: 'mission.resume',
      description: 'Resume the paused mission.',
      run: () => attempt(() => operations.setStatus('RUNNING'), 'The mission is running again.'),
    },
    isPaused,
  );

  useVoiceAction(
    {
      name: 'mission.abort',
      description: 'Stop the mission for good without completing it.',
      confirm: 'Abort this mission? It cannot be restarted.',
      run: () => attempt(() => operations.setStatus('ABORTED'), 'Aborted the mission.'),
    },
    isRunning || isPaused,
  );

  useVoiceAction({
    name: 'session.sign_out',
    description: 'Sign the user out of MindOS. This also ends the voice conversation.',
    confirm: 'Sign out of MindOS now?',
    run: () => attempt(() => operations.signOut(), 'Signing you out.'),
  });
}

/** The mission in words: what the agent needs to answer "where are we?" without reading the screen. */
function describeMission(snapshot: MissionSnapshot | undefined): string {
  if (snapshot === undefined) {
    return 'No mission is running. The user can start one with a title and a directive (mission.create).';
  }

  const { mission, phases, activePhaseIndex, uptimeSec } = snapshot;
  const phase = phases[activePhaseIndex];
  const parts = [
    `Mission "${mission.title}" is ${mission.status.toLowerCase()}, up ${String(Math.round(uptimeSec / 60))} minutes.`,
    `Directive: ${mission.directive}.`,
  ];

  if (phase === undefined) {
    parts.push('No phase is in progress.');
  } else {
    const done = phase.objectives.filter((objective) => objective.status === 'DONE').length;
    const list = phase.objectives
      .map(
        (objective, index) =>
          `${String(index + 1)}. ${objective.label} (${objective.status.toLowerCase()})`,
      )
      .join('; ');

    parts.push(
      `Phase ${String(activePhaseIndex + 1)} of ${String(phases.length)}: ${phase.label} — ${phase.title}.`,
      `${String(done)} of ${String(phase.objectives.length)} objectives done: ${list}.`,
    );
  }

  return parts.join(' ');
}

/** Resolves "2", "second", "next" or a spoken label to one objective. */
function resolveObjective<T extends { readonly label: string; readonly status: string }>(
  objectives: readonly T[],
  spoken: string,
): T | undefined {
  const phrase = spoken.toLowerCase().trim();

  if (phrase === 'next' || phrase === 'current') {
    return objectives.find((objective) => objective.status !== 'DONE');
  }

  const position =
    Number.parseInt(phrase, 10) || ORDINALS[phrase.replace(/^the\s+/, '').replace(/\s+one$/, '')];
  if (position !== undefined && position > 0) return objectives[position - 1];

  const ranked = objectives
    .map((objective) => ({ objective, score: matchScore(objective.label, spoken) }))
    .filter(({ score }) => score >= 0.35)
    .sort((a, b) => b.score - a.score);

  return ranked[0]?.objective;
}

/** Runs a mutation and phrases its outcome for the agent to say. */
async function attempt(
  operation: () => Promise<unknown>,
  success: string,
): Promise<VoiceActionResult> {
  try {
    await operation();
    return { ok: true, message: success };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof ApiError ? error.message : 'The app could not do that just now.',
    };
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}
