import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  advanceMissionSchema,
  appendMissionEventSchema,
  createMissionSchema,
  setMissionSignalSchema,
  setObjectiveStatusSchema,
  updateMissionSchema,
  type AdvanceMissionInput,
  type AppendMissionEventInput,
  type CreateMissionInput,
  type MissionDTO,
  type MissionEventDTO,
  type MissionSnapshotDTO,
  type SetMissionSignalInput,
  type SetObjectiveStatusInput,
  type UpdateMissionInput,
} from '@mindos/shared';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../core/pipes/zod-validation.pipe';
import { MissionService } from '../application/mission.service';
import { MissionSnapshotService } from '../application/mission-snapshot.service';
import { toMissionDTO } from '../application/mission.mapper';

/**
 * REST surface for Mission Control.
 *
 * Reads go through `MissionSnapshotService` — the same read model the gateway
 * pushes on connect — so a client that refetches gets a byte-identical shape to
 * one that reconnects.
 */
@Controller('missions')
export class MissionController {
  constructor(
    private readonly missions: MissionService,
    private readonly snapshots: MissionSnapshotService,
  ) {}

  @Get()
  async list(@CurrentUser('id') userId: string): Promise<MissionDTO[]> {
    const rows = await this.missions.list(userId);
    return rows.map(toMissionDTO);
  }

  /**
   * The mission the HUD opens on. Returns `null` rather than 404 — no missions
   * yet is an empty state the client renders, not an error it handles.
   */
  @Get('active')
  active(
    @CurrentUser('id') userId: string,
  ): Promise<MissionSnapshotDTO | null> {
    return this.snapshots.getLatest(userId);
  }

  @Get(':id')
  snapshot(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MissionSnapshotDTO> {
    return this.snapshots.get(userId, id);
  }

  @Post()
  async create(
    @CurrentUser('id') userId: string,
    @Body(new ZodValidationPipe(createMissionSchema)) dto: CreateMissionInput,
  ): Promise<MissionDTO> {
    return toMissionDTO(await this.missions.create(userId, dto));
  }

  @Patch(':id')
  async update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateMissionSchema)) dto: UpdateMissionInput,
  ): Promise<MissionDTO> {
    return toMissionDTO(await this.missions.update(userId, id, dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.missions.remove(userId, id);
  }

  /** Close the active phase and start the next. Returns the fresh snapshot. */
  @Post(':id/advance')
  async advance(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(advanceMissionSchema)) dto: AdvanceMissionInput,
  ): Promise<MissionSnapshotDTO> {
    await this.missions.advance(userId, id, dto);
    return this.snapshots.get(userId, id);
  }

  @Post(':id/objectives/:objectiveId')
  async setObjective(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('objectiveId', ParseUUIDPipe) objectiveId: string,
    @Body(new ZodValidationPipe(setObjectiveStatusSchema))
    dto: SetObjectiveStatusInput,
  ): Promise<MissionSnapshotDTO> {
    await this.missions.setObjectiveStatus(userId, id, objectiveId, dto.status);
    return this.snapshots.get(userId, id);
  }

  @Post(':id/signals')
  async setSignal(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(setMissionSignalSchema))
    dto: SetMissionSignalInput,
  ): Promise<MissionSnapshotDTO> {
    await this.missions.setSignal(userId, id, dto);
    return this.snapshots.get(userId, id);
  }

  /** Append a terminal log line. Also the hook for external mission drivers. */
  @Post(':id/events')
  async appendEvent(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(appendMissionEventSchema))
    dto: AppendMissionEventInput,
  ): Promise<MissionEventDTO> {
    await this.missions.findOrThrow(userId, id);
    return this.missions.log(userId, id, dto);
  }
}
