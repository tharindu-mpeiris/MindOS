import { Injectable } from '@nestjs/common';
import { Prisma } from '@mindos/database';
import { PrismaService } from '../../../core/prisma/prisma.service';
import type { EndReason } from '../domain/voice-session';
import {
  ActiveSessionConflict,
  type CreateSessionInput,
  type CreatedSession,
  type VoiceSessionRepositoryPort,
  type VoiceSessionRecord,
} from '../application/ports/voice-session.repository.port';

/**
 * Prisma adapter for voice sessions.
 *
 * This is the only file in the voice module that knows Prisma exists. The
 * `P2002` → `ActiveSessionConflict` translation lives here specifically so the
 * use case can express "a session is already active" without importing a
 * database error type.
 */
@Injectable()
export class PrismaVoiceSessionRepository implements VoiceSessionRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateSessionInput): Promise<CreatedSession> {
    const agentSession = await this.prisma.agentSession.create({
      data: {
        userId: input.userId,
        agentId: input.agentId,
        modality: 'VOICE',
      },
      select: { id: true },
    });

    try {
      const created = await this.prisma.voiceSession.create({
        data: {
          userId: input.userId,
          agentSessionId: agentSession.id,
          // Placeholder until the room is provisioned. `roomName` is unique,
          // so it must be distinct per session even before the real name.
          roomName: `pending-${agentSession.id}`,
          status: 'PROVISIONING',
          locale: input.locale,
          recordingEnabled: input.recordingEnabled,
        },
        select: { id: true },
      });

      return {
        voiceSessionId: created.id,
        agentSessionId: agentSession.id,
      };
    } catch (err) {
      // Compensate: do not leave an orphaned agent session behind.
      await this.deleteAgentSession(agentSession.id);

      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        // The partial unique index rejected a second active session — this is
        // the race that an application-level check could not close.
        throw new ActiveSessionConflict(await this.findActiveId(input.userId));
      }
      throw err;
    }
  }

  async markFailed(id: string, reason: EndReason): Promise<void> {
    await this.prisma.voiceSession.update({
      where: { id },
      data: { status: 'FAILED', endReason: reason, endedAt: new Date() },
    });
  }

  async attachRoom(id: string, roomName: string): Promise<void> {
    await this.prisma.voiceSession.update({
      where: { id },
      data: { roomName, status: 'CONNECTING' },
    });
  }

  async markConnected(id: string, userId: string): Promise<void> {
    await this.prisma.voiceSession.updateMany({
      where: { id, userId },
      data: { status: 'ACTIVE', connectedAt: new Date() },
    });
  }

  async findById(
    id: string,
    userId: string,
  ): Promise<VoiceSessionRecord | null> {
    const row = await this.prisma.voiceSession.findFirst({
      where: { id, userId },
      select: {
        id: true,
        userId: true,
        agentSessionId: true,
        roomName: true,
        status: true,
        locale: true,
        turnCount: true,
        interruptionCount: true,
        recordingEnabled: true,
        startedAt: true,
        connectedAt: true,
        endedAt: true,
      },
    });
    return row as VoiceSessionRecord | null;
  }

  async findActiveId(userId: string): Promise<string | null> {
    const row = await this.prisma.voiceSession.findFirst({
      where: {
        userId,
        status: {
          in: ['PROVISIONING', 'CONNECTING', 'ACTIVE', 'RECONNECTING'],
        },
      },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  async end(id: string, userId: string, reason: EndReason): Promise<void> {
    const session = await this.prisma.voiceSession.findFirst({
      where: { id, userId },
      select: { agentSessionId: true },
    });
    if (!session) return;

    await this.prisma.$transaction([
      this.prisma.voiceSession.updateMany({
        where: { id, userId },
        data: { status: 'ENDED', endReason: reason, endedAt: new Date() },
      }),
      this.prisma.agentSession.updateMany({
        where: { id: session.agentSessionId, userId },
        data: { status: 'ENDED', endedAt: new Date() },
      }),
    ]);
  }

  async incrementInterruptions(id: string): Promise<void> {
    await this.prisma.voiceSession.update({
      where: { id },
      data: { interruptionCount: { increment: 1 } },
    });
  }

  async resolveDefaultAgentId(userId: string): Promise<string> {
    const existing = await this.prisma.agent.findFirst({
      where: { userId, isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (existing) return existing.id;

    const created = await this.prisma.agent.create({
      data: {
        userId,
        name: 'MINDOS',
        kind: 'ASSISTANT',
        promptId: 'voice-assistant',
        promptVersion: 1,
      },
      select: { id: true },
    });
    return created.id;
  }

  async deleteAgentSession(agentSessionId: string): Promise<void> {
    await this.prisma.agentSession
      .delete({ where: { id: agentSessionId } })
      .catch(() => undefined); // already gone is fine
  }
}
