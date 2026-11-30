import { Logger, OnModuleInit } from '@nestjs/common';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { WS_EVENTS } from '@mindos/shared';
import { authenticateSocket } from '../../core/ws/ws-auth';
import { GraphService } from './graph.service';
import { GraphEvents } from './graph.events';

interface AuthedSocket extends Socket {
  data: { userId?: string };
}

/**
 * Streams live graph updates. On connect, authenticates, joins the user room,
 * and pushes a full snapshot. Subsequent node/edge additions (from the user or
 * the agent) are fanned out to that user's room in real time.
 */
@WebSocketGateway({
  namespace: '/graph',
  cors: {
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  },
})
export class GraphGateway implements OnGatewayConnection, OnModuleInit {
  private readonly logger = new Logger(GraphGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly graph: GraphService,
    private readonly events: GraphEvents,
  ) {}

  onModuleInit(): void {
    // Fan out every mutation to its owner's room.
    this.events.stream$.subscribe((m) => {
      const room = `user:${m.userId}`;
      if (m.kind === 'node') {
        this.server.to(room).emit(WS_EVENTS.GRAPH_NODE_ADDED, m.node);
      } else {
        this.server.to(room).emit(WS_EVENTS.GRAPH_EDGE_ADDED, m.edge);
      }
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

    const snapshot = await this.graph.getGraph(userId);
    client.emit(WS_EVENTS.GRAPH_SNAPSHOT, snapshot);
  }
}
