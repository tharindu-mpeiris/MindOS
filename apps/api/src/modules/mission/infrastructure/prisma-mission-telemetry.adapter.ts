import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../core/prisma/prisma.service';
import type {
  AgentActivitySample,
  MissionTelemetryPort,
} from '../application/ports/mission-telemetry.port';

/** Turns sampled for the heartbeat trace. Matches the widest sparkline. */
const TURN_SAMPLE_SIZE = 26;

/**
 * Projects the HUD gauges from work the system actually did.
 *
 * Reads `tool_executions` and `agent_turns` — the tables the agent runtime
 * already writes on every turn — so no changes to `turn-runtime.service.ts` or
 * `tool-executor.service.ts` were needed to make Mission Control live. Both
 * queries are served by existing indexes:
 * `tool_executions(userId, toolName, createdAt desc)` and
 * `agent_turns(userId, startedAt desc)`.
 */
@Injectable()
export class PrismaMissionTelemetryAdapter implements MissionTelemetryPort {
  constructor(private readonly prisma: PrismaService) {}

  async sample(userId: string, windowSec: number): Promise<AgentActivitySample> {
    const since = new Date(Date.now() - windowSec * 1000);

    const [executions, turns] = await Promise.all([
      this.prisma.toolExecution.groupBy({
        by: ['ok'],
        where: { userId, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.agentTurn.findMany({
        where: { userId, totalMs: { not: null } },
        orderBy: { startedAt: 'desc' },
        take: TURN_SAMPLE_SIZE,
        select: { totalMs: true },
      }),
    ]);

    const succeeded =
      executions.find((group) => group.ok)?._count._all ?? 0;
    const failed = executions.find((group) => !group.ok)?._count._all ?? 0;
    const total = succeeded + failed;

    return {
      toolCallCount: total,
      // No calls in the window is not a failure — an idle agent should not read
      // as a broken one, so an empty window is perfect reliability.
      toolOkRate: total === 0 ? 1 : succeeded / total,
      // Query is newest-first for the index; the trace renders oldest-first.
      turnLatenciesMs: turns
        .map((turn) => turn.totalMs ?? 0)
        .reverse(),
    };
  }
}
