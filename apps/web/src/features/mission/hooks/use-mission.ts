'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateMissionInput,
  MissionObjectiveStatus,
  MissionSnapshotDTO,
} from '@mindos/shared';
import { missionApi } from '../api/mission.api';
import { missionKeys } from '../api/keys';
import { useMissionStream } from './use-mission-stream';

export interface UseMission {
  snapshot: MissionSnapshotDTO | null;
  loading: boolean;
  error: string | null;
  /** Whether the realtime channel is up. Drives the log's STREAMING light. */
  connected: boolean;
  advance: (complete?: boolean) => Promise<void>;
  setObjectiveStatus: (
    objectiveId: string,
    status: MissionObjectiveStatus,
  ) => Promise<void>;
  create: (input: CreateMissionInput) => Promise<void>;
}

/**
 * The mission the HUD renders.
 *
 * One query plus one socket, sharing a single cache entry: the query fetches
 * the snapshot on mount, and `useMissionStream` writes deltas into the same key
 * as they arrive.
 *
 * `refetchOnWindowFocus` is off deliberately. The socket already delivers a
 * full snapshot on (re)connect, so refetching on focus would fire a redundant
 * request every time the operator alt-tabs back to a dashboard they leave open
 * all day.
 */
export function useMission(): UseMission {
  const queryClient = useQueryClient();
  const { connected } = useMissionStream();

  const query = useQuery({
    queryKey: missionKeys.active(),
    queryFn: missionApi.active,
    refetchOnWindowFocus: false,
    // The socket is the update path; polling would duplicate it.
    staleTime: Infinity,
  });

  const snapshot = query.data ?? null;

  /**
   * Pipeline mutations return the full snapshot, so the response is written
   * straight into the cache rather than triggering an invalidate-and-refetch
   * round trip.
   */
  const writeSnapshot = useCallback(
    (next: MissionSnapshotDTO) => {
      queryClient.setQueryData(missionKeys.active(), next);
    },
    [queryClient],
  );

  const advanceMutation = useMutation({
    mutationFn: ({ id, complete }: { id: string; complete: boolean }) =>
      missionApi.advance(id, { complete }),
    onSuccess: writeSnapshot,
  });

  const objectiveMutation = useMutation({
    mutationFn: ({
      id,
      objectiveId,
      status,
    }: {
      id: string;
      objectiveId: string;
      status: MissionObjectiveStatus;
    }) => missionApi.setObjectiveStatus(id, objectiveId, status),
    onSuccess: writeSnapshot,
  });

  const createMutation = useMutation({
    mutationFn: missionApi.create,
    // A new mission becomes the active one, and its snapshot has to be built
    // server-side from the seeded pipeline — so this is the one path that does
    // refetch rather than patching the cache from the response.
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: missionKeys.all }),
  });

  return {
    snapshot,
    loading: query.isPending,
    error: query.error ? (query.error as Error).message : null,
    connected,
    advance: useCallback(
      async (complete = true) => {
        if (!snapshot) return;
        await advanceMutation.mutateAsync({ id: snapshot.mission.id, complete });
      },
      [advanceMutation, snapshot],
    ),
    setObjectiveStatus: useCallback(
      async (objectiveId: string, status: MissionObjectiveStatus) => {
        if (!snapshot) return;
        await objectiveMutation.mutateAsync({
          id: snapshot.mission.id,
          objectiveId,
          status,
        });
      },
      [objectiveMutation, snapshot],
    ),
    create: useCallback(
      async (input: CreateMissionInput) => {
        await createMutation.mutateAsync(input);
      },
      [createMutation],
    ),
  };
}
