import { Injectable, OnModuleInit } from '@nestjs/common';
import { AiPort } from '../../ai/ai.port';
import { GraphService } from '../../graph/graph.service';
import type { ToolDescriptor } from '../domain/tool-descriptor';
import { ToolRegistryService } from '../application/tool-registry.service';

/**
 * Built-in tools, registered with correct side-effect classification.
 *
 * This is the substantive change over the original BuiltinToolsService: it
 * classified nothing, so `add_concept` — which writes to the user's knowledge
 * graph — executed as freely as a read-only search. Under the new registry
 * both graph mutations are WRITE and pass through the confirmation gate.
 */
@Injectable()
export class BuiltinToolsProvider implements OnModuleInit {
  constructor(
    private readonly ai: AiPort,
    private readonly graph: GraphService,
    private readonly registry: ToolRegistryService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.searchKnowledge());
    this.registry.register(this.addConcept());
    this.registry.register(this.rememberRelationship());
  }

  private searchKnowledge(): ToolDescriptor {
    return {
      name: 'search_knowledge',
      description:
        "Search the user's personal knowledge base (notes, files, memories) for relevant information. Use this before answering factual questions about the user's own content.",
      source: 'BUILTIN',
      sideEffect: 'READ',
      requiresConfirmation: false,
      idempotent: true,
      costHint: 'medium',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to look for' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      execute: async (args, ctx) => {
        const query = String(args.query ?? '');
        ctx.onProgress?.('Searching your knowledge…', query);
        const hits = await this.ai.search({
          userId: ctx.userId,
          query,
          topK: 6,
        });
        if (hits.length === 0) return 'No relevant knowledge found.';
        return hits
          .map((h, i) => `[${i + 1}] (${h.ownerType}) ${h.content}`)
          .join('\n');
      },
    };
  }

  private addConcept(): ToolDescriptor {
    return {
      name: 'add_concept',
      description:
        'Add a concept/entity node to the knowledge graph so it is remembered and visualized.',
      source: 'BUILTIN',
      // Writes to the user's graph. Previously auto-executed.
      sideEffect: 'WRITE',
      requiresConfirmation: true,
      // Upsert by label, so a repeat is harmless — safe to retry.
      idempotent: true,
      costHint: 'low',
      parameters: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          type: {
            type: 'string',
            description:
              'Category: Concepts, Skills, Tools, Worlds, Suites, Notes, Files, Wiki, Router',
          },
        },
        required: ['label'],
        additionalProperties: false,
      },
      readback: (args) =>
        `Add "${String(args.label ?? '')}" to your knowledge graph?`,
      execute: async (args, ctx) => {
        const label = String(args.label ?? '').trim();
        if (!label) throw new Error('label is required');
        ctx.onProgress?.('Adding to graph…', label);
        const node = await this.graph.upsertNodeByLabel(
          ctx.userId,
          label,
          String(args.type ?? 'Concepts'),
        );
        return `Added concept "${node.label}" (id ${node.id}).`;
      },
    };
  }

  private rememberRelationship(): ToolDescriptor {
    return {
      name: 'remember_relationship',
      description:
        'Record that two concepts are related, creating a link in the knowledge graph. Creates the concept nodes if they do not exist yet.',
      source: 'BUILTIN',
      sideEffect: 'WRITE',
      requiresConfirmation: true,
      idempotent: true,
      costHint: 'low',
      parameters: {
        type: 'object',
        properties: {
          source: { type: 'string' },
          target: { type: 'string' },
          relation: {
            type: 'string',
            description: 'e.g. "depends_on", "part_of", "related_to"',
          },
        },
        required: ['source', 'target'],
        additionalProperties: false,
      },
      readback: (args) =>
        `Link "${String(args.source ?? '')}" to "${String(args.target ?? '')}" in your graph?`,
      execute: async (args, ctx) => {
        const source = String(args.source ?? '').trim();
        const target = String(args.target ?? '').trim();
        if (!source || !target) throw new Error('source and target are required');
        ctx.onProgress?.('Linking concepts…', `${source} → ${target}`);
        await this.graph.linkByLabel(
          ctx.userId,
          source,
          target,
          String(args.relation ?? 'related_to'),
        );
        return `Linked "${source}" → "${target}".`;
      },
    };
  }
}
