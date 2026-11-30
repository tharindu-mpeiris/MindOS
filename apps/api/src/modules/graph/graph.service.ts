import { Injectable, Logger } from '@nestjs/common';
import type {
  CreateEdgeInput,
  CreateNodeInput,
  GraphCategory,
  GraphDTO,
  GraphEdgeDTO,
  GraphNodeDTO,
} from '@mindos/shared';
import { PrismaService } from '../../core/prisma/prisma.service';
import { GraphEvents } from './graph.events';

@Injectable()
export class GraphService {
  private readonly logger = new Logger(GraphService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: GraphEvents,
  ) {}

  async getGraph(userId: string): Promise<GraphDTO> {
    const [nodes, edges] = await Promise.all([
      this.prisma.graphNode.findMany({ where: { userId } }),
      this.prisma.graphEdge.findMany({ where: { userId } }),
    ]);
    return {
      nodes: nodes.map((n) => this.toNodeDTO(n)),
      edges: edges.map((e) => this.toEdgeDTO(e)),
      categories: this.countCategories(nodes.map((n) => n.type)),
    };
  }

  async createNode(
    userId: string,
    input: CreateNodeInput,
  ): Promise<GraphNodeDTO> {
    const node = await this.prisma.graphNode.create({
      data: {
        userId,
        label: input.label,
        type: input.type,
        data: input.data as object,
      },
    });
    const dto = this.toNodeDTO(node);
    this.events.publish({ userId, kind: 'node', node: dto });
    return dto;
  }

  /** Find a node by (label, type) or create it — used by the agent. */
  async upsertNodeByLabel(
    userId: string,
    label: string,
    type: string,
  ): Promise<GraphNodeDTO> {
    const existing = await this.prisma.graphNode.findFirst({
      where: { userId, label: { equals: label, mode: 'insensitive' } },
    });
    if (existing) return this.toNodeDTO(existing);
    return this.createNode(userId, { label, type, data: {} });
  }

  async createEdge(
    userId: string,
    input: CreateEdgeInput,
  ): Promise<GraphEdgeDTO> {
    const edge = await this.prisma.graphEdge.upsert({
      where: {
        sourceId_targetId_relation: {
          sourceId: input.sourceId,
          targetId: input.targetId,
          relation: input.relation,
        },
      },
      update: { weight: input.weight },
      create: { userId, ...input },
    });
    const dto = this.toEdgeDTO(edge);
    this.events.publish({ userId, kind: 'edge', edge: dto });
    return dto;
  }

  /** Link two concepts by label (creating nodes if needed) — agent-friendly. */
  async linkByLabel(
    userId: string,
    sourceLabel: string,
    targetLabel: string,
    relation = 'related_to',
    type = 'Concepts',
  ): Promise<{ source: GraphNodeDTO; target: GraphNodeDTO; edge: GraphEdgeDTO }> {
    const source = await this.upsertNodeByLabel(userId, sourceLabel, type);
    const target = await this.upsertNodeByLabel(userId, targetLabel, type);
    const edge = await this.createEdge(userId, {
      sourceId: source.id,
      targetId: target.id,
      relation,
      weight: 1,
    });
    return { source, target, edge };
  }

  /**
   * Bootstrap the graph from the user's existing knowledge. Notes/files/memories
   * become nodes; edges link items that share tags, and items to their chats.
   * Idempotent-ish: skips entities already represented (by data.sourceId).
   */
  async generateFromEntities(userId: string): Promise<GraphDTO> {
    const [notes, files, memories] = await Promise.all([
      this.prisma.note.findMany({
        where: { userId },
        select: { id: true, title: true, tags: true },
      }),
      this.prisma.fileAsset.findMany({
        where: { userId },
        select: { id: true, filename: true },
      }),
      this.prisma.memory.findMany({
        where: { userId },
        select: { id: true, content: true },
      }),
    ]);

    const existing = await this.prisma.graphNode.findMany({
      where: { userId },
      select: { data: true },
    });
    const seen = new Set(
      existing
        .map((n) => (n.data as { sourceId?: string })?.sourceId)
        .filter(Boolean) as string[],
    );

    const tagIndex = new Map<string, string[]>(); // tag -> nodeIds

    const ensure = async (
      sourceId: string,
      label: string,
      type: string,
      tags: string[] = [],
    ): Promise<string | null> => {
      if (seen.has(sourceId)) return null;
      const node = await this.prisma.graphNode.create({
        data: { userId, label: label.slice(0, 120) || 'Untitled', type, data: { sourceId } },
      });
      seen.add(sourceId);
      this.events.publish({ userId, kind: 'node', node: this.toNodeDTO(node) });
      for (const t of tags) {
        tagIndex.set(t, [...(tagIndex.get(t) ?? []), node.id]);
      }
      return node.id;
    };

    for (const n of notes) await ensure(n.id, n.title, 'Notes', n.tags);
    for (const f of files) await ensure(f.id, f.filename, 'Files');
    for (const m of memories)
      await ensure(m.id, m.content.slice(0, 60), 'Concepts');

    // Link nodes that share a tag.
    for (const ids of tagIndex.values()) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          await this.createEdge(userId, {
            sourceId: ids[i]!,
            targetId: ids[j]!,
            relation: 'shares_tag',
            weight: 0.6,
          }).catch(() => undefined);
        }
      }
    }

    this.logger.log(`Generated graph for user ${userId}`);
    return this.getGraph(userId);
  }

  private countCategories(types: string[]): GraphCategory[] {
    const counts = new Map<string, number>();
    for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);
  }

  private toNodeDTO(n: {
    id: string;
    label: string;
    type: string;
    data: unknown;
  }): GraphNodeDTO {
    return {
      id: n.id,
      label: n.label,
      type: n.type,
      data: (n.data ?? {}) as Record<string, unknown>,
    };
  }

  private toEdgeDTO(e: {
    id: string;
    sourceId: string;
    targetId: string;
    relation: string;
    weight: number;
  }): GraphEdgeDTO {
    return {
      id: e.id,
      sourceId: e.sourceId,
      targetId: e.targetId,
      relation: e.relation,
      weight: e.weight,
    };
  }
}
