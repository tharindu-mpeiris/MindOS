import type {
  AdvanceMissionInput,
  AppendMissionEventInput,
  CreateMissionInput,
  MissionDTO,
  MissionEventDTO,
  MissionObjectiveStatus,
  MissionSnapshotDTO,
  UpdateMissionInput,
} from '@mindos/shared';
import { api } from '@/lib/api';

/** Transport functions. No React, no cache — pure request/response. */
export const missionApi = {
  list: (): Promise<MissionDTO[]> => api<MissionDTO[]>('/missions'),

  /** `null` when the account has no missions yet — an empty state, not a 404. */
  active: (): Promise<MissionSnapshotDTO | null> =>
    api<MissionSnapshotDTO | null>('/missions/active'),

  snapshot: (id: string): Promise<MissionSnapshotDTO> =>
    api<MissionSnapshotDTO>(`/missions/${id}`),

  create: (input: CreateMissionInput): Promise<MissionDTO> =>
    api<MissionDTO>('/missions', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  update: (id: string, input: UpdateMissionInput): Promise<MissionDTO> =>
    api<MissionDTO>(`/missions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  remove: (id: string): Promise<void> =>
    api<void>(`/missions/${id}`, { method: 'DELETE' }),

  // Mutations that move the pipeline return the whole snapshot: advancing a
  // phase changes objectives, the solution path and the log at once, so a
  // partial response would just force an immediate refetch.
  advance: (
    id: string,
    input: AdvanceMissionInput = { complete: true },
  ): Promise<MissionSnapshotDTO> =>
    api<MissionSnapshotDTO>(`/missions/${id}/advance`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  setObjectiveStatus: (
    id: string,
    objectiveId: string,
    status: MissionObjectiveStatus,
  ): Promise<MissionSnapshotDTO> =>
    api<MissionSnapshotDTO>(`/missions/${id}/objectives/${objectiveId}`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),

  appendEvent: (
    id: string,
    input: AppendMissionEventInput,
  ): Promise<MissionEventDTO> =>
    api<MissionEventDTO>(`/missions/${id}/events`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
};
