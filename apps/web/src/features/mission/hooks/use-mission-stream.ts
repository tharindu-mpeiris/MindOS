'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import {
  WS_EVENTS,
  type MissionEventPushed,
  type MissionMetricPushed,
  type MissionObjectivePushed,
  type MissionPhasePushed,
  type MissionSnapshotDTO,
} from '@mindos/shared';
import { env } from '@/lib/env';
import { missionKeys } from '../api/keys';
import {
  applyMissionEvent,
  applyMissionMetric,
  applyMissionObjective,
  applyMissionPatch,
  applyMissionPhase,
} from '../lib/apply-delta';

/**
 * Keeps the cached mission snapshot live.
 *
 * The socket does not hold its own copy of the mission: it writes deltas
 * straight into the same TanStack Query cache entry `useMission` reads. That is
 * what makes a refetch and a socket update interchangeable — with two sources
 * of truth, a reconnect would visibly fight with whatever was already on
 * screen.
 *
 * Every handler is a pure function from `lib/apply-delta`, so what happens to
 * the snapshot is testable without a socket.
 */
export function useMissionStream(): { connected: boolean } {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = io(`${env.apiUrl}/mission`, {
      withCredentials: true,
      transports: ['websocket'],
    });

    /** Apply a pure reducer to the cached snapshot. */
    const patch = (
      reducer: (
        snapshot: MissionSnapshotDTO | null,
      ) => MissionSnapshotDTO | null,
    ) => {
      queryClient.setQueryData<MissionSnapshotDTO | null>(
        missionKeys.active(),
        (current) => reducer(current ?? null),
      );
    };

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    // The server pushes a full snapshot on connect, which doubles as recovery:
    // a session that missed deltas while offline is made whole without needing
    // a separate refetch.
    socket.on(
      WS_EVENTS.MISSION_SNAPSHOT,
      (snapshot: MissionSnapshotDTO | null) => {
        queryClient.setQueryData(missionKeys.active(), snapshot);
      },
    );

    socket.on(WS_EVENTS.MISSION_PATCH, (payload: Parameters<typeof applyMissionPatch>[1]) =>
      patch((snapshot) => applyMissionPatch(snapshot, payload)),
    );
    socket.on(WS_EVENTS.MISSION_EVENT, (payload: MissionEventPushed) =>
      patch((snapshot) => applyMissionEvent(snapshot, payload)),
    );
    socket.on(WS_EVENTS.MISSION_METRIC, (payload: MissionMetricPushed) =>
      patch((snapshot) => applyMissionMetric(snapshot, payload)),
    );
    socket.on(WS_EVENTS.MISSION_PHASE, (payload: MissionPhasePushed) =>
      patch((snapshot) => applyMissionPhase(snapshot, payload)),
    );
    socket.on(WS_EVENTS.MISSION_OBJECTIVE, (payload: MissionObjectivePushed) =>
      patch((snapshot) => applyMissionObjective(snapshot, payload)),
    );

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queryClient]);

  return { connected };
}
