import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ApiError } from '@/lib/api-error';
import { missionApi } from '@/features/mission/api/mission.api';
import { missionKeys } from '@/features/mission/api/keys';
import type { MissionObjectiveStatus, MissionSnapshot, MissionStatus } from '@/features/mission/types';

/**
 * The user's live mission.
 *
 * `staleTime: Infinity` is deliberate and is the point of the design: once the
 * snapshot has loaded, the hub keeps it current. Refetching on an interval
 * would pull a whole mission to learn what a delta already told us.
 *
 * A 404 is a real answer — there is no mission — so it is not retried.
 */
export function useActiveMission(): UseQueryResult<MissionSnapshot> {
  return useQuery({
    queryKey: missionKeys.active(),
    queryFn: missionApi.getActive,
    staleTime: Infinity,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 2,
  });
}

/** Starts a mission and seeds the cache with its opening snapshot. */
export function useCreateMission() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: missionApi.create,
    onSuccess: (snapshot) => {
      // Seeded rather than invalidated: the command already returned the
      // snapshot, so refetching it would be a second round trip for data
      // already in hand.
      queryClient.setQueryData(missionKeys.active(), snapshot);
      queryClient.setQueryData(missionKeys.detail(snapshot.mission.id), snapshot);
      void queryClient.invalidateQueries({ queryKey: missionKeys.list() });
    },
  });
}

/**
 * Advances the pipeline.
 *
 * Nothing is written to the cache on success. The same change arrives over the
 * hub as a `mission:phase` frame, and applying it in both places is the one way
 * the HUD could disagree with itself.
 */
export function useAdvanceMission(missionId: string | undefined) {
  return useMutation({
    mutationFn: (complete: boolean) => {
      if (missionId === undefined) {
        throw new Error('No mission to advance.');
      }

      return missionApi.advance(missionId, complete);
    },
  });
}

/** Moves one objective to a new state. */
export function useSetObjectiveStatus(missionId: string | undefined) {
  return useMutation({
    mutationFn: ({
      objectiveId,
      status,
    }: {
      objectiveId: string;
      status: MissionObjectiveStatus;
    }) => {
      if (missionId === undefined) {
        throw new Error('No mission to update.');
      }

      return missionApi.setObjectiveStatus(missionId, objectiveId, status);
    },
  });
}

/**
 * Pauses, resumes, aborts or fails the mission.
 *
 * Like advancing, nothing is written to the cache here: the server pushes the
 * new header as a `mission:patch` frame.
 */
export function useSetMissionStatus(missionId: string | undefined) {
  return useMutation({
    mutationFn: (status: Exclude<MissionStatus, 'PLANNED' | 'COMPLETED'>) => {
      if (missionId === undefined) {
        throw new Error('No mission to update.');
      }

      return missionApi.setStatus(missionId, status);
    },
  });
}
