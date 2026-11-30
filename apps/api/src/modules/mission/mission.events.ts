import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import type {
  MissionDTO,
  MissionEventDTO,
  MissionMetricDTO,
  MissionObjectiveDTO,
  MissionPhaseDTO,
} from '@mindos/shared';

/**
 * Decouples mission writes from the WebSocket layer, exactly as
 * `modules/graph/graph.events.ts` does for the knowledge graph: services
 * publish here, `MissionGateway` subscribes and fans out to the owner's room.
 * Without this the service and the gateway would depend on each other.
 *
 * Every variant carries `userId` because routing is per-user — the gateway
 * should never have to look a mission's owner back up to know where to send it.
 */
export type MissionMutation =
  | { userId: string; missionId: string; kind: 'mission'; mission: MissionDTO }
  | { userId: string; missionId: string; kind: 'event'; event: MissionEventDTO }
  | { userId: string; missionId: string; kind: 'metric'; metric: MissionMetricDTO }
  | {
      userId: string;
      missionId: string;
      kind: 'phase';
      phases: MissionPhaseDTO[];
      activePhaseIndex: number;
    }
  | {
      userId: string;
      missionId: string;
      kind: 'objective';
      phaseId: string;
      objective: MissionObjectiveDTO;
    };

@Injectable()
export class MissionEvents {
  private readonly subject = new Subject<MissionMutation>();
  readonly stream$ = this.subject.asObservable();

  publish(mutation: MissionMutation): void {
    this.subject.next(mutation);
  }
}
