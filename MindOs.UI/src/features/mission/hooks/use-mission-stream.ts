import {
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
  type HubConnection,
} from '@microsoft/signalr';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { readAccessToken } from '@/lib/api-client';
import { env } from '@/lib/env';
import { missionKeys } from '@/features/mission/api/keys';
import {
  applyMissionEvent,
  applyMissionMetric,
  applyMissionObjective,
  applyMissionPatch,
  applyMissionPhases,
  applyMissionSignal,
} from '@/features/mission/lib/apply-delta';
import type {
  Mission,
  MissionEvent,
  MissionMetric,
  MissionObjectivePushed,
  MissionPhasePushed,
  MissionSignal,
  MissionSnapshot,
} from '@/features/mission/types';

/** Whether the HUD is receiving live updates. */
export type StreamStatus = 'connecting' | 'live' | 'offline';

/**
 * Subscribes to the mission hub and folds every delta into the query cache.
 *
 * The cache is the single store: the snapshot query owns the data and this hook
 * only updates it. Keeping a second copy in component state is how a HUD ends
 * up showing one value in the gauge and another in the header.
 *
 * The access token is read per connection attempt rather than captured once,
 * because it is short-lived and a reconnect may happen after a refresh has
 * replaced it.
 */
export function useMissionStream(missionId: string | undefined): StreamStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StreamStatus>('connecting');

  useEffect(() => {
    if (missionId === undefined) {
      return;
    }

    const connection = buildConnection();

    /** Applies a delta to whichever cache entries hold this mission. */
    const update = (apply: (snapshot: MissionSnapshot) => MissionSnapshot) => {
      for (const key of [missionKeys.active(), missionKeys.detail(missionId)]) {
        queryClient.setQueryData<MissionSnapshot>(key, (current) =>
          current === undefined ? current : apply(current),
        );
      }
    };

    connection.on('mission:snapshot', (snapshot: MissionSnapshot) => {
      // The hub pushes a full snapshot on connect, which is also the recovery
      // path: after a dropped connection the client takes the server's view
      // wholesale rather than trying to replay what it missed.
      queryClient.setQueryData(missionKeys.active(), snapshot);
      queryClient.setQueryData(missionKeys.detail(snapshot.mission.id), snapshot);
    });

    connection.on('mission:patch', (mission: Mission) => {
      update((snapshot) => applyMissionPatch(snapshot, mission));
    });

    connection.on('mission:event', (entry: MissionEvent) => {
      update((snapshot) => applyMissionEvent(snapshot, entry));
    });

    connection.on('mission:metric', (metric: MissionMetric) => {
      update((snapshot) => applyMissionMetric(snapshot, metric));
    });

    connection.on('mission:phase', (pushed: MissionPhasePushed) => {
      update((snapshot) => applyMissionPhases(snapshot, pushed));
    });

    connection.on('mission:objective', (pushed: MissionObjectivePushed) => {
      update((snapshot) => applyMissionObjective(snapshot, pushed));
    });

    connection.on('mission:signal', (signal: MissionSignal) => {
      update((snapshot) => applyMissionSignal(snapshot, signal));
    });

    connection.onreconnecting(() => {
      setStatus('connecting');
    });

    connection.onreconnected(() => {
      setStatus('live');
      void connection.invoke('Watch', missionId);
    });

    connection.onclose(() => {
      setStatus('offline');
    });

    void connection
      .start()
      .then(async () => {
        setStatus('live');

        // Watch explicitly rather than relying on the hub's connect-time
        // default: the HUD may be showing a mission other than the live one.
        await connection.invoke('Watch', missionId);
      })
      .catch(() => {
        setStatus('offline');
      });

    return () => {
      // Stopping an already-stopped connection throws, and StrictMode runs
      // this cleanup immediately after the first mount.
      if (connection.state !== HubConnectionState.Disconnected) {
        void connection.stop();
      }
    };
  }, [missionId, queryClient]);

  return status;
}

function buildConnection(): HubConnection {
  return new HubConnectionBuilder()
    .withUrl(`${env.apiBaseUrl}/hubs/mission`, {
      // The hub reads this from the query string: a WebSocket handshake
      // cannot carry an Authorization header, which is why the API only
      // accepts a query-string token on hub paths.
      accessTokenFactory: () => getAccessTokenForHub(),
    })
    .withAutomaticReconnect()
    .configureLogging(env.isDevelopment ? LogLevel.Warning : LogLevel.Error)
    .build();
}

/**
 * The access token the hub connects with.
 *
 * Read on each attempt rather than captured once, so a reconnect after a
 * refresh uses the new token instead of the expired one. The dependency runs
 * one way: the API client knows nothing about SignalR.
 */
function getAccessTokenForHub(): string {
  return readAccessToken() ?? '';
}
