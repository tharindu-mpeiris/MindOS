import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../core/prisma/prisma.service';
import type {
  BootstrapRepositoryPort,
  GraphHighlight,
  SessionBootstrap,
} from '../application/ports/bootstrap.repository.port';

/** How many graph nodes to surface as "what you have been working on". */
const HIGHLIGHT_LIMIT = 6;

/** How many long-term memories to carry as standing context. */
const SALIENT_MEMORY_LIMIT = 5;

/**
 * Reads for the session bootstrap.
 *
 * Every query here runs before the greeting is spoken, so they run in parallel
 * and each is independently optional — a user with no graph, no history and no
 * settings must still be greeted. Returning empty is always preferable to
 * throwing: the failure mode of a strict version is an assistant that will not
 * start.
 */
@Injectable()
export class PrismaBootstrapRepository implements BootstrapRepositoryPort {
  private readonly logger = new Logger(PrismaBootstrapRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async load(userId: string): Promise<SessionBootstrap> {
    const [user, settings, highlights, lastSession, memories] =
      await Promise.all([
        this.prisma.user
          .findUnique({ where: { id: userId }, select: { name: true } })
          .catch(() => null),
        this.prisma.userSettings
          .findUnique({
            where: { userId },
            select: { preferences: true, locale: true },
          })
          .catch(() => null),
        this.loadHighlights(userId),
        this.prisma.agentSession
          .findFirst({
            where: { userId, summary: { not: null } },
            orderBy: { lastTurnAt: 'desc' },
            select: { summary: true, lastTurnAt: true, endedAt: true },
          })
          .catch(() => null),
        this.prisma.memory
          .findMany({
            where: { userId, supersededById: null },
            // Decay-ranked rather than newest-first: what the assistant should
            // know about the user is what has stayed important, not what was
            // mentioned most recently.
            orderBy: [{ decayScore: 'desc' }, { importance: 'desc' }],
            take: SALIENT_MEMORY_LIMIT,
            select: { content: true },
          })
          .catch(() => []),
      ]);

    return {
      profile: {
        name: user?.name ?? null,
        preferences:
          settings?.preferences && typeof settings.preferences === 'object'
            ? (settings.preferences as Record<string, unknown>)
            : {},
        locale: settings?.locale ?? 'en',
      },
      highlights,
      lastSummary: lastSession?.summary ?? null,
      lastSessionEndedAt: lastSession?.endedAt ?? lastSession?.lastTurnAt ?? null,
      salientMemories: memories.map((m) => m.content),
    };
  }

  /**
   * Most connected graph nodes.
   *
   * Degree is computed in SQL rather than by loading the graph and counting in
   * memory — a mature second brain has tens of thousands of edges, and this
   * sits on the startup path.
   */
  private async loadHighlights(userId: string): Promise<GraphHighlight[]> {
    try {
      const rows = await this.prisma.$queryRawUnsafe<
        Array<{ label: string; type: string; degree: bigint }>
      >(
        `
        SELECT n.label,
               n.type,
               COUNT(e.id) AS degree
        FROM graph_nodes n
        LEFT JOIN graph_edges e
          ON e."sourceId" = n.id OR e."targetId" = n.id
        WHERE n."userId" = $1
        GROUP BY n.id, n.label, n.type
        ORDER BY degree DESC, n."updatedAt" DESC
        LIMIT $2
        `,
        userId,
        HIGHLIGHT_LIMIT,
      );

      return rows.map((r) => ({
        label: r.label,
        type: r.type,
        degree: Number(r.degree),
      }));
    } catch (err) {
      this.logger.warn(`graph highlights unavailable: ${String(err)}`);
      return [];
    }
  }
}
