import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { GraphEdgeDTO, GraphNodeDTO } from '@mindos/shared';

export type GraphMutation =
  | { userId: string; kind: 'node'; node: GraphNodeDTO }
  | { userId: string; kind: 'edge'; edge: GraphEdgeDTO };

/**
 * Decouples graph writes from the WebSocket layer. GraphService publishes
 * mutations here; GraphGateway subscribes and fans them out to sockets. This
 * avoids a circular dependency between the service and the gateway.
 */
@Injectable()
export class GraphEvents {
  private readonly subject = new Subject<GraphMutation>();
  readonly stream$ = this.subject.asObservable();

  publish(mutation: GraphMutation): void {
    this.subject.next(mutation);
  }
}
