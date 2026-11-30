import { apiRequest } from '@/lib/api-client';
import type {
  MissionObjectiveStatus,
  MissionSnapshot,
  MissionStatus,
  MissionSummary,
} from '@/features/mission/types';

/** Body for starting a mission. */
export interface CreateMissionInput {
  readonly title: string;
  readonly directive: string;
  readonly scope?: string;
  readonly accent?: string;
}

/**
 * The mission endpoints.
 *
 * Paths appear here and nowhere else, so a route rename is one edit rather than
 * a search through components.
 */
export const missionApi = {
  /** The user's live mission, or a 404 when there is none. */
  getActive: (): Promise<MissionSnapshot> =>
    apiRequest<MissionSnapshot>('/api/missions/active'),

  /** One mission's full snapshot. */
  getById: (missionId: string): Promise<MissionSnapshot> =>
    apiRequest<MissionSnapshot>(`/api/missions/${missionId}`),

  /** The user's missions, newest first. */
  list: (): Promise<readonly MissionSummary[]> =>
    apiRequest<MissionSummary[]>('/api/missions'),

  /** Starts a mission and returns its opening snapshot. */
  create: (input: CreateMissionInput): Promise<MissionSnapshot> =>
    apiRequest<MissionSnapshot>('/api/missions', { method: 'POST', body: input }),

  /**
   * Closes the active phase and opens the next.
   *
   * The response is discarded: the same change arrives over the hub as a
   * `mission:phase` frame, and applying it twice would be the one path where
   * the HUD could disagree with itself.
   */
  advance: async (missionId: string, complete = true): Promise<void> => {
    await apiRequest<unknown>(`/api/missions/${missionId}/advance`, {
      method: 'POST',
      body: { complete },
    });
  },

  /** Moves one objective to a new state. */
  setObjectiveStatus: async (
    missionId: string,
    objectiveId: string,
    status: MissionObjectiveStatus,
  ): Promise<void> => {
    await apiRequest<unknown>(`/api/missions/${missionId}/objectives/${objectiveId}`, {
      method: 'POST',
      body: { status },
    });
  },

  /**
   * Moves the mission through its lifecycle: pause, resume, abort or fail.
   *
   * The response is discarded for the same reason as `advance`: the change
   * arrives over the hub as a `mission:patch` frame.
   */
  setStatus: async (missionId: string, status: Exclude<MissionStatus, 'PLANNED' | 'COMPLETED'>): Promise<void> => {
    await apiRequest<unknown>(`/api/missions/${missionId}`, { method: 'PATCH', body: { status } });
  },

  /** Deletes a mission and everything recorded against it. */
  remove: async (missionId: string): Promise<void> => {
    await apiRequest<undefined>(`/api/missions/${missionId}`, { method: 'DELETE' });
  },
} as const;
