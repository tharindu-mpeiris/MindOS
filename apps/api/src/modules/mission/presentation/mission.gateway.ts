import { Logger, OnModuleInit } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { WS_EVENTS } from '@mindos/shared';
import { authenticateSocket } from '../../../core/ws/ws-auth';
import { wsConnections } from '../../../core/telemetry/metrics';
import { MissionSnapshotService } from '../application/mission-snapshot.service';
import { MissionEvents } from '../mission.events';

interface AuthedSocket extends Socket {
  data: { userId?: string };
}

/** Delta kind → socket event. One table instead of a switch with five arms. */
const EVENT_FOR_KIND = {
  mission: WS_EVENTS.MISSION_PATCH,
  event: WS_EVENTS.MISSION_EVENT,
  metric: WS_EVENTS.MISSION_METRIC,
  phase: WS_EVENTS.MISSION_PHASE,
  objective: WS_EVENTS.MISSION_OBJECTIVE,
} as const;

/**
 * Streams Mission Control.
 *
 * Same shape as `modules/graph/graph.gateway.ts`: authenticate, join the user
 * room, push a full snapshot on connect, then fan out deltas. The snapshot comes
 * from `MissionSnapshotService`, the identical read model the REST controller
 * serves — the socket path never assembles its own payload.
 */
@WebSocketGateway({
  namespace: '/mission',
  cors: {
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  },
})
export class MissionGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit
{
  private readonly logger = new Logger(MissionGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly snapshots: MissionSnapshotService,
    private readonly events: MissionEvents,
  ) {}

  onModuleInit(): void {
    this.events.stream$.subscribe((mutation) => {
      const { userId, missionId, kind } = mutation;
      // Payloads drop `userId`/`kind`: routing metadata the client already
      // knows from the room it is in and the event name it received.
      const { userId: _u, kind: _k, ...payload } = mutation;
      this.server.to(`user:${userId}`).emit(EVENT_FOR_KIND[kind], {
        ...payload,
        missionId,
      });
    });
  }

  async handleConnection(client: AuthedSocket): Promise<void> {
    const userId = await authenticateSocket(client);
    if (!userId) {
      client.disconnect(true);
      return;
    }
    client.data.userId = userId;
    await client.join(`user:${userId}`);
    wsConnections.inc({ namespace: 'mission' });

    try {
      // Null is a legitimate answer — the client renders the "no mission" state
      // rather than waiting forever for a snapshot that will never arrive.
      const snapshot = await this.snapshots.getLatest(userId);
      client.emit(WS_EVENTS.MISSION_SNAPSHOT, snapshot);
    } catch (err) {
      // A failed snapshot must not kill the socket: the deltas that follow are
      // still useful, and the client can refetch over REST.
      //
      // Deliberately *not* emitting null here. Null means "this account has no
      // missions", and a client that receives it writes that into its cache and
      // renders an empty state — so emitting null on failure would report a
      // database outage as "no active mission". Staying quiet leaves the
      // client's own failed fetch to surface the error truthfully.
      this.logger.error(`mission snapshot failed: ${String(err)}`);
    }
  }

  handleDisconnect(): void {
    wsConnections.dec({ namespace: 'mission' });
  }
}
