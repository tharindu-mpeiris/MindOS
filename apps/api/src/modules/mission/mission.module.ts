import { Module } from '@nestjs/common';
import { MissionService } from './application/mission.service';
import { MissionSnapshotService } from './application/mission-snapshot.service';
import { MissionTelemetryService } from './application/mission-telemetry.service';
import { MissionRepository } from './application/ports/mission.repository.port';
import { MISSION_TELEMETRY } from './application/ports/mission-telemetry.port';
import { PrismaMissionRepository } from './infrastructure/prisma-mission.repository';
import { PrismaMissionTelemetryAdapter } from './infrastructure/prisma-mission-telemetry.adapter';
import { MissionController } from './presentation/mission.controller';
import { MissionGateway } from './presentation/mission.gateway';
import { MissionEvents } from './mission.events';

/**
 * Mission Control. Owns the HUD's domain: a mission, its phase pipeline, the
 * objectives inside each phase, the terminal log, and the gauge time series.
 *
 * Gauges are projected from `tool_executions` / `agent_turns` rather than
 * written by the agent runtime, so this module reads real activity without the
 * agent needing to know Mission Control exists.
 */
@Module({
  controllers: [MissionController],
  providers: [
    MissionService,
    MissionSnapshotService,
    MissionTelemetryService,
    MissionEvents,
    MissionGateway,
    { provide: MissionRepository, useClass: PrismaMissionRepository },
    { provide: MISSION_TELEMETRY, useClass: PrismaMissionTelemetryAdapter },
  ],
  exports: [MissionService, MissionSnapshotService],
})
export class MissionModule {}
