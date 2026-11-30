import { Injectable, Logger } from '@nestjs/common';
import {
  STANDARD_PIPELINE,
  STANDARD_SIGNALS,
  type AdvanceMissionInput,
  type AppendMissionEventInput,
  type CreateMissionInput,
  type MissionEventDTO,
  type MissionObjectiveStatus,
  type SetMissionSignalInput,
  type UpdateMissionInput,
} from '@mindos/shared';
import {
  MissionNotFoundError,
  MissionNotRunnableError,
  MissionObjectiveNotFoundError,
  MissionPipelineEmptyError,
} from '../domain/mission.errors';
import { activePhaseIndex, planAdvance } from '../domain/mission-phase.machine';
import { buildSolutionPath } from '../domain/solution-path';
import { MissionEvents } from '../mission.events';
import {
  MissionRepository,
  type MissionRecord,
} from './ports/mission.repository.port';
import {
  toEventDTO,
  toMissionDTO,
  toObjectiveDTO,
  toPhaseDTOs,
} from './mission.mapper';

/** Statuses from which the pipeline may still move. */
const RUNNABLE = new Set(['PLANNED', 'RUNNING', 'PAUSED']);

/**
 * Mission write side.
 *
 * Every mutation follows the same three steps: decide (pure domain), persist
 * (one repository call), publish (a delta on `MissionEvents`). The gateway
 * turns those deltas into socket messages, so the HUD never has to refetch a
 * whole mission to move one bar.
 */
@Injectable()
export class MissionService {
  private readonly logger = new Logger(MissionService.name);

  constructor(
    private readonly repo: MissionRepository,
    private readonly events: MissionEvents,
  ) {}

  list(userId: string): Promise<MissionRecord[]> {
    return this.repo.list(userId);
  }

  async findOrThrow(userId: string, id: string): Promise<MissionRecord> {
    const mission = await this.repo.findById(userId, id);
    if (!mission) throw new MissionNotFoundError(id);
    return mission;
  }

  /**
   * Start a mission. Omitting `phases` seeds the standard five-phase pipeline,
   * so a caller can begin with nothing but a title and a directive.
   */
  async create(
    userId: string,
    input: CreateMissionInput,
  ): Promise<MissionRecord> {
    const phases =
      input.phases?.map((p) => ({
        key: p.key,
        label: p.key,
        title: p.title,
        durationSec: p.durationSec,
        objectives: p.objectives.map((o) => o.label),
      })) ??
      STANDARD_PIPELINE.map((p) => ({
        key: p.key,
        label: p.key,
        title: p.title,
        durationSec: p.durationSec,
        objectives: p.objectives,
      }));

    // Falling back to the user's default assistant is what puts a real model on
    // the HUD's identity panel. A mission with no agent is legitimate (an
    // operator can run one by hand), but it is never what the caller meant when
    // they simply omitted the field.
    const agentId =
      input.agentId ?? (await this.repo.findDefaultAgent(userId))?.id ?? null;

    const mission = await this.repo.create({
      userId,
      agentId,
      sessionId: input.sessionId ?? null,
      title: input.title,
      directive: input.directive,
      scope: input.scope,
      accent: input.accent,
      phases,
      signals: STANDARD_SIGNALS,
    });

    await this.refreshPath(mission.id);
    await this.log(userId, mission.id, {
      level: 'OK',
      tag: 'INIT',
      text: `mission "${mission.title}" armed · ${phases.length} phases queued`,
    });

    // A freshly created mission has no ACTIVE phase; advancing once starts the
    // first. Doing it here means the HUD is never shown a pipeline where every
    // step is PENDING and nothing appears to be happening.
    await this.advance(userId, mission.id, { complete: true });

    return this.findOrThrow(userId, mission.id);
  }

  async update(
    userId: string,
    id: string,
    input: UpdateMissionInput,
  ): Promise<MissionRecord> {
    await this.findOrThrow(userId, id);
    const updated = await this.repo.update(id, {
      ...input,
      // Reaching a terminal status stamps the end time in the same write, so a
      // completed mission can never be missing its duration.
      ...(input.status && !RUNNABLE.has(input.status)
        ? { endedAt: new Date() }
        : {}),
    });
    this.events.publish({
      userId,
      missionId: id,
      kind: 'mission',
      mission: toMissionDTO(updated),
    });
    return updated;
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.findOrThrow(userId, id);
    await this.repo.delete(userId, id);
  }

  /**
   * Move the pipeline on one step: close the ACTIVE phase and start the next.
   * The decision is made by `planAdvance`; this method only persists it and
   * announces the result.
   */
  async advance(
    userId: string,
    id: string,
    input: AdvanceMissionInput,
  ): Promise<void> {
    const mission = await this.findOrThrow(userId, id);
    if (!RUNNABLE.has(mission.status)) {
      throw new MissionNotRunnableError(id, mission.status);
    }

    const [phases, objectives] = await Promise.all([
      this.repo.loadPhases(id),
      this.repo.loadObjectives(id),
    ]);
    if (phases.length === 0) throw new MissionPipelineEmptyError(id);

    const now = new Date();
    const plan = planAdvance(phases, objectives, {
      complete: input.complete,
      now,
    });
    await this.repo.applyAdvance(id, plan);

    if (plan.missionCompleted) {
      await this.repo.update(id, { status: 'COMPLETED', endedAt: now });
    } else if (mission.status === 'PLANNED') {
      await this.repo.update(id, { status: 'RUNNING' });
    }

    // Objective statuses moved, so the search-space relevance moved with them.
    await this.refreshPath(id);
    await this.publishPipeline(userId, id);

    const closed = plan.phases.find((p) => p.status !== 'ACTIVE');
    const started = phases.find((p) => p.id === plan.nextPhaseId);
    await this.log(userId, id, {
      level: plan.missionCompleted ? 'OK' : 'RUN',
      tag: 'PHASE',
      text: plan.missionCompleted
        ? 'pipeline complete · audit record sealed'
        : started
          ? `${started.label.toLowerCase()} phase engaged — ${started.title.toLowerCase()}`
          : `phase ${closed?.status.toLowerCase() ?? 'closed'}`,
    });

    if (plan.missionCompleted) {
      const finished = await this.repo.findById(userId, id);
      if (finished) {
        this.events.publish({
          userId,
          missionId: id,
          kind: 'mission',
          mission: toMissionDTO(finished),
        });
      }
    }
  }

  /** Move one objective. Used by operators and, later, by the agent runtime. */
  async setObjectiveStatus(
    userId: string,
    missionId: string,
    objectiveId: string,
    status: MissionObjectiveStatus,
  ): Promise<void> {
    await this.findOrThrow(userId, missionId);
    const updated = await this.repo.setObjectiveStatus(
      missionId,
      objectiveId,
      status,
      new Date(),
    );
    if (!updated) throw new MissionObjectiveNotFoundError(objectiveId);

    await this.refreshPath(missionId);
    this.events.publish({
      userId,
      missionId,
      kind: 'objective',
      phaseId: updated.phaseId,
      objective: toObjectiveDTO(updated),
    });
    await this.log(userId, missionId, {
      level: status === 'FAILED' ? 'WARN' : status === 'DONE' ? 'OK' : 'RUN',
      tag: 'OBJ',
      text: `${updated.label.toLowerCase()} → ${status.toLowerCase()}`,
    });
  }

  async setSignal(
    userId: string,
    missionId: string,
    input: SetMissionSignalInput,
  ): Promise<void> {
    await this.findOrThrow(userId, missionId);
    await this.repo.upsertSignal(missionId, input);
    await this.log(userId, missionId, {
      level: input.state === 'BLOCKED' ? 'WARN' : 'INFO',
      tag: 'SIGNAL',
      text: `${input.label.toLowerCase()} → ${input.state.toLowerCase()}`,
    });
  }

  /**
   * Append a terminal log line and push it to any connected HUD.
   *
   * Public because the sampler and, eventually, the agent runtime write here
   * too — this is the one door into the log.
   */
  async log(
    userId: string,
    missionId: string,
    input: AppendMissionEventInput,
  ): Promise<MissionEventDTO> {
    const record = await this.repo.appendEvent({
      missionId,
      phaseId: await this.activePhaseId(missionId),
      level: input.level,
      tag: input.tag,
      text: input.text,
    });
    const event = toEventDTO(record);
    this.events.publish({ userId, missionId, kind: 'event', event });
    return event;
  }

  /** Recompute and broadcast the whole pipeline after a structural change. */
  private async publishPipeline(
    userId: string,
    missionId: string,
  ): Promise<void> {
    const [phases, objectives] = await Promise.all([
      this.repo.loadPhases(missionId),
      this.repo.loadObjectives(missionId),
    ]);
    this.events.publish({
      userId,
      missionId,
      kind: 'phase',
      phases: toPhaseDTOs(phases, objectives, new Date()),
      activePhaseIndex: activePhaseIndex(
        [...phases].sort((a, b) => a.ordinal - b.ordinal),
      ),
    });
  }

  /**
   * Rebuild the solution-path graph from the current objective statuses.
   *
   * Cheap and idempotent, so it runs after anything that can change a status
   * rather than being maintained incrementally — an incremental version would
   * have to handle every transition and would drift the first time one was
   * missed.
   */
  private async refreshPath(missionId: string): Promise<void> {
    try {
      const [phases, objectives] = await Promise.all([
        this.repo.loadPhases(missionId),
        this.repo.loadObjectives(missionId),
      ]);
      const draft = buildSolutionPath(phases, objectives);
      await this.repo.replacePath(missionId, draft.nodes, draft.edges);
    } catch (err) {
      // The path panel is a visualization; failing to rebuild it must never
      // fail the transition that triggered the rebuild.
      this.logger.warn(
        `solution path rebuild failed for ${missionId}: ${String(err)}`,
      );
    }
  }

  private async activePhaseId(missionId: string): Promise<string | null> {
    const phases = await this.repo.loadPhases(missionId);
    return phases.find((p) => p.status === 'ACTIVE')?.id ?? null;
  }
}
