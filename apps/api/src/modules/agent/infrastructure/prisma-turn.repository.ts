import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@mindos/database';
import { DEFAULT_CHAT_MODEL } from '@mindos/shared';
import { PrismaService } from '../../../core/prisma/prisma.service';
import type {
  EnsureSessionInput,
  FinalizeTurnInput,
  RecordExecutionInput,
  SessionModality,
  StartTurnInput,
  TurnRecord,
  TurnRepositoryPort,
} from '../application/ports/turn.repository.port';

/**
 * Prisma adapter for agent sessions and turns.
 *
 * Note what is deliberately absent: no external calls (model, HTTP, S3) happen
 * inside these transactions. Holding a Postgres connection open across a
 * multi-second model call exhausts the pool under load, which is the most
 * common way a Node service falls over.
 */
@Injectable()
export class PrismaTurnRepository implements TurnRepositoryPort {
  private readonly logger = new Logger(PrismaTurnRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async ensureDefaultAgent(
    userId: string,
    modality: SessionModality,
  ): Promise<string> {
    const existing = await this.prisma.agent.findFirst({
      where: { userId, kind: 'ASSISTANT', isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (existing) return existing.id;

    const agent = await this.prisma.agent.create({
      data: {
        userId,
        name: 'MINDOS',
        description: "The user's personal assistant.",
        kind: 'ASSISTANT',
        // Stated explicitly rather than left to the column default. The schema
        // default is a string literal Prisma cannot import, so relying on it
        // meant the free-tier model was chosen in a file that has no way to
        // know it changed. This is the one authoritative value.
        model: DEFAULT_CHAT_MODEL,
        // The prompt itself lives in the versioned registry; the agent row only
        // pins which version it is on, so a rollback is a DB update.
        promptId: modality === 'VOICE' ? 'voice-assistant' : 'text-assistant',
        promptVersion: 1,
      },
      select: { id: true },
    });
    this.logger.log(`created default agent ${agent.id} for user ${userId}`);
    return agent.id;
  }

  async ensureSession(input: EnsureSessionInput): Promise<string> {
    // Reuse the live session for this chat so a conversation is one session
    // rather than one per message.
    if (input.chatId) {
      const existing = await this.prisma.agentSession.findFirst({
        where: {
          userId: input.userId,
          chatId: input.chatId,
          status: 'ACTIVE',
        },
        select: { id: true },
      });
      if (existing) return existing.id;
    }

    const session = await this.prisma.agentSession.create({
      data: {
        userId: input.userId,
        agentId: input.agentId,
        chatId: input.chatId ?? null,
        modality: input.modality,
      },
      select: { id: true },
    });
    return session.id;
  }

  async startTurn(
    input: StartTurnInput,
  ): Promise<{ id: string; index: number }> {
    // `index` is derived inside the transaction; the unique (sessionId, index)
    // constraint is what actually prevents a duplicate under concurrency.
    return this.prisma.$transaction(
      async (tx) => {
        const agg = await tx.agentTurn.aggregate({
          where: { sessionId: input.sessionId },
          _max: { index: true },
        });
        const index = (agg._max.index ?? -1) + 1;

        const turn = await tx.agentTurn.create({
          data: {
            sessionId: input.sessionId,
            userId: input.userId,
            agentId: input.agentId,
            index,
            input: input.input,
            inputSource: input.inputSource,
            promptId: input.promptId ?? null,
            promptVersion: input.promptVersion ?? null,
            model: input.model ?? null,
            status: 'RUNNING',
          },
          select: { id: true, index: true },
        });

        await tx.agentSession.update({
          where: { id: input.sessionId },
          data: { turnCount: { increment: 1 }, lastTurnAt: new Date() },
        });

        return turn;
      },
      { timeout: 10_000, isolationLevel: 'ReadCommitted' },
    );
  }

  async finalizeTurn(
    turnId: string,
    userId: string,
    input: FinalizeTurnInput,
  ): Promise<void> {
    const { timings = {}, usage = {} } = input;

    await this.prisma.$transaction(
      async (tx) => {
        const turn = await tx.agentTurn.update({
          where: { id: turnId },
          data: {
            status: input.status,
            state: input.state,
            response: input.response ?? null,
            fullResponse: input.fullResponse ?? null,
            interruptedAtMs: input.interruptedAtMs ?? null,
            error: input.error ?? null,
            errorClass: input.errorClass ?? null,
            ttftMs: timings.ttftMs ?? null,
            firstAudioMs: timings.firstAudioMs ?? null,
            totalMs: timings.totalMs ?? null,
            contextMs: timings.contextMs ?? null,
            sttMs: timings.sttMs ?? null,
            ttsTtfbMs: timings.ttsTtfbMs ?? null,
            inputTokens: usage.inputTokens ?? 0,
            outputTokens: usage.outputTokens ?? 0,
            cachedTokens: usage.cachedTokens ?? 0,
            costUsd: new Prisma.Decimal(usage.costUsd ?? 0),
            retrievedMemoryIds: input.retrievedMemoryIds ?? [],
            retrievedChunkIds: input.retrievedChunkIds ?? [],
            contextPrefetchHit: input.contextPrefetchHit ?? false,
            handoffToAgentId: input.handoffToAgentId ?? null,
            endedAt: new Date(),
          },
          select: { sessionId: true },
        });

        // Roll usage up onto the session so cost per conversation does not
        // require scanning every turn.
        await tx.agentSession.update({
          where: { id: turn.sessionId },
          data: {
            totalTokens: {
              increment: (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
            },
            totalCostUsd: { increment: new Prisma.Decimal(usage.costUsd ?? 0) },
          },
        });
      },
      { timeout: 10_000, isolationLevel: 'ReadCommitted' },
    );
  }

  async recordExecution(input: RecordExecutionInput): Promise<void> {
    try {
      await this.prisma.toolExecution.create({
        data: {
          turnId: input.turnId,
          userId: input.userId,
          toolName: input.toolName,
          toolSource: input.toolSource,
          sideEffect: input.sideEffect,
          arguments: (input.arguments ?? {}) as Prisma.InputJsonValue,
          result: (input.result ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          ok: input.ok,
          errorClass: input.errorClass ?? null,
          errorMsg: input.errorMsg ?? null,
          attempts: input.attempts ?? 1,
          durationMs: input.durationMs ?? null,
          timedOut: input.timedOut ?? false,
          idempotencyKey: input.idempotencyKey ?? null,
          confirmationRequired: input.confirmationRequired ?? false,
          confirmedByUser: input.confirmedByUser ?? false,
          mcpServerId: input.mcpServerId ?? null,
        },
      });
    } catch (err) {
      // A unique violation on idempotencyKey means this exact call already ran
      // — that is the mechanism working, not a failure.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        this.logger.debug(
          `duplicate tool execution suppressed for ${input.toolName}`,
        );
        return;
      }
      throw err;
    }
  }

  async findTurn(turnId: string, userId: string): Promise<TurnRecord | null> {
    const turn = await this.prisma.agentTurn.findFirst({
      where: { id: turnId, userId },
      select: {
        id: true,
        sessionId: true,
        index: true,
        input: true,
        response: true,
        status: true,
      },
    });
    return turn as TurnRecord | null;
  }

  async endSession(
    sessionId: string,
    userId: string,
    status: 'ENDED' | 'HANDED_OFF' | 'FAILED',
  ): Promise<void> {
    await this.prisma.agentSession.updateMany({
      where: { id: sessionId, userId },
      data: { status, endedAt: new Date() },
    });
  }
}
