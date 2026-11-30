import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { MissionMetricKey } from '@mindos/shared';
import { activePhaseIndex } from '../domain/mission-phase.machine';
import {
  focusIntensityPct,
  heartbeatBand,
  pathConfidencePct,
  throughputPerSec,
} from '../domain/telemetry.projection';
import { MissionEvents } from '../mission.events';
import { MissionRepository } from './ports/mission.repository.port';
import {
  MISSION_TELEMETRY,
  type MissionTelemetryPort,
} from './ports/mission-telemetry.port';
import { toMetricDTO, toPhaseDTOs } from './mission.mapper';

/** How often gauges are resampled. Matches the HUD's 1 Hz visual cadence. */
const SAMPLE_INTERVAL_MS = 2_000;
/** Trailing window each sample summarizes. */
const WINDOW_SEC = 30;
/** History length pushed with each delta, so a sparkline can render at once. */
const HISTORY_LENGTH = 40;

/**
 * Keeps the HUD gauges live.
 *
 * Runs one timer for the whole process and fans out to every RUNNING mission,
 * rather than a timer per mission — the projection query is per user, and a
 * timer per mission would multiply identical queries by the number of open
 * missions.
 *
 * `setInterval` rather than `@nestjs/schedule`: this is the only scheduled work
 * in the API and it is not worth a dependency for one timer.
 */
@Injectable()
export class MissionTelemetryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MissionTelemetryService.name);
  private timer: NodeJS.Timeout | null = null;
  /** Trailing samples per mission+key, so deltas can carry a full sparkline. */
  private readonly history = new Map<string, number[]>();
  private sampling = false;

  constructor(
    private readonly repo: MissionRepository,
    private readonly events: MissionEvents,
    @Inject(MISSION_TELEMETRY)
    private readonly telemetry: MissionTelemetryPort,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.tick();
    }, SAMPLE_INTERVAL_MS);
    // Do not hold the process open for a metrics timer.
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick(): Promise<void> {
    // A slow database must not let ticks pile up on top of each other.
    if (this.sampling) return;
    this.sampling = true;
    try {
      const running = await this.repo.listRunning();
      for (const mission of running) {
        await this.sampleMission(mission.id, mission.userId);
      }
    } catch (err) {
      this.logger.warn(`telemetry tick failed: ${String(err)}`);
    } finally {
      this.sampling = false;
    }
  }

  private async sampleMission(missionId: string, userId: string): Promise<void> {
    const aggregate = await this.repo.loadAggregate(userId, missionId, {
      eventLimit: 0,
      metricLimit: 0,
    });
    if (!aggregate) return;

    const activity = await this.telemetry.sample(userId, WINDOW_SEC);
    const { mission, objectives, signals } = aggregate;

    const suppressible = signals.filter((s) => s.group === 'SUPPRESSION');
    const suppressed = suppressible.filter(
      (s) => s.state === 'FILTERED' || s.state === 'BLOCKED',
    );
    const done = objectives.filter((o) => o.status === 'DONE').length;
    const runningObjectives = objectives.filter(
      (o) => o.status === 'RUNNING',
    ).length;

    const heartbeat = heartbeatBand(activity.turnLatenciesMs);

    const values: Record<MissionMetricKey, number> = {
      FOCUS_INTENSITY: focusIntensityPct({
        lockPct: mission.focusLockPct,
        suppressedSignals: suppressed.length,
        suppressibleSignals: suppressible.length,
        runningObjectives,
      }),
      PATH_CONFIDENCE: pathConfidencePct(
        done,
        objectives.length,
        activity.toolOkRate,
      ),
      TOOL_THROUGHPUT: throughputPerSec(activity.toolCallCount, WINDOW_SEC),
      // The band is per-turn; the gauge reports the most recent turn, while the
      // sparkline in the identity panel gets the trailing series.
      HEARTBEAT: heartbeat.at(-1) ?? 0,
    };

    for (const [key, value] of Object.entries(values) as [
      MissionMetricKey,
      number,
    ][]) {
      const record = await this.repo.recordMetric(missionId, key, value);
      this.events.publish({
        userId,
        missionId,
        kind: 'metric',
        metric: toMetricDTO(record, this.remember(missionId, key, value)),
      });
    }

    // Phase progress is elapsed-against-budget, so it changes with the clock
    // rather than with any event. Re-publishing the pipeline on each tick is
    // what keeps the footer's meters moving between advances; deriving it on
    // the client instead would let a skewed browser clock disagree with the
    // pipeline's real state.
    this.events.publish({
      userId,
      missionId,
      kind: 'phase',
      phases: toPhaseDTOs(aggregate.phases, objectives, new Date()),
      activePhaseIndex: activePhaseIndex(
        [...aggregate.phases].sort((a, b) => a.ordinal - b.ordinal),
      ),
    });
  }

  /** Append to the in-memory trailing window and return it, oldest first. */
  private remember(
    missionId: string,
    key: MissionMetricKey,
    value: number,
  ): number[] {
    const id = `${missionId}:${key}`;
    const next = [...(this.history.get(id) ?? []), value].slice(-HISTORY_LENGTH);
    this.history.set(id, next);
    return next;
  }
}
