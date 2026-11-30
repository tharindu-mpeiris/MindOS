import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  isSettingsPanelId,
  settingsPanelLabel,
  SETTINGS_PANELS,
  SETTINGS_PANEL_IDS,
} from '@mindos/shared';
import { AiPort } from '../../ai/ai.port';
import { GraphService } from '../../graph/graph.service';
import { McpService } from '../../mcp/mcp.service';
import type { AgentTool } from '../../mcp/agent-tool';

/**
 * Registers MindOS's built-in agent tools with the MCP hub at startup:
 *  - search_knowledge      → RAG retrieval over notes/files/memories
 *  - add_concept           → create a graph node (grows the graph live)
 *  - remember_relationship → link two concepts (grows the graph live)
 *  - open_settings_panel   → open a configuration surface in the client
 *
 * Because graph writes flow through GraphService → GraphEvents → GraphGateway,
 * anything the agent "remembers" animates into the user's graph in real time.
 */
@Injectable()
export class BuiltinToolsService implements OnModuleInit {
  constructor(
    private readonly ai: AiPort,
    private readonly graph: GraphService,
    private readonly mcp: McpService,
  ) {}

  onModuleInit(): void {
    this.mcp.register(this.searchKnowledge());
    this.mcp.register(this.addConcept());
    this.mcp.register(this.rememberRelationship());
    this.mcp.register(this.openSettingsPanel());
  }

  /**
   * Open a configuration surface.
   *
   * The fallback half of a two-stage resolver: the browser first matches what
   * the user said against `SETTINGS_PANELS[].aliases` and opens the panel with
   * no model call at all. This runs only when that misses — "I want to
   * configure my tools" rather than "open MCP configuration" — which is what
   * keeps a free-tier request budget from being spent on the phrasings we can
   * already recognise for free.
   *
   * The enum and the description are generated from the shared catalogue, so a
   * new panel becomes callable here without touching this file.
   */
  private openSettingsPanel(): AgentTool {
    return {
      descriptor: {
        name: 'open_settings_panel',
        description: [
          "Open one of the application's settings or configuration screens for the user.",
          'Call this whenever the user asks to open, show, change, or configure any of these:',
          ...SETTINGS_PANELS.map((p) => `- ${p.id} (${p.label}): ${p.description}`),
        ].join('\n'),
        source: 'builtin',
        parameters: {
          type: 'object',
          properties: {
            panel: {
              type: 'string',
              enum: [...SETTINGS_PANEL_IDS],
              description: 'Which settings screen to open.',
            },
          },
          required: ['panel'],
        },
      },
      execute: async (args, ctx) => {
        const panel = args.panel;
        if (!isSettingsPanelId(panel)) {
          // Returned rather than thrown: the model reads this and can retry
          // with a valid id, where a throw would just fail the turn.
          return `Error: unknown panel "${String(panel)}". Valid panels: ${SETTINGS_PANEL_IDS.join(', ')}.`;
        }

        const label = settingsPanelLabel(panel);
        ctx.onStep?.(`Opening ${label}…`);

        if (!ctx.onUiAction) {
          // No screen attached — say so plainly instead of claiming success.
          return `Cannot open ${label}: this session has no user interface attached.`;
        }
        ctx.onUiAction({ type: 'open_panel', panel });
        return `Opened ${label}.`;
      },
    };
  }

  private searchKnowledge(): AgentTool {
    return {
      descriptor: {
        name: 'search_knowledge',
        description:
          "Search the user's personal knowledge base (notes, files, memories) for relevant information. Use this before answering factual questions about the user's own content.",
        source: 'builtin',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'What to look for' },
          },
          required: ['query'],
        },
      },
      execute: async (args, ctx) => {
        const query = String(args.query ?? '');
        ctx.onStep?.('Searching your knowledge…', query);
        const hits = await this.ai.search({ userId: ctx.userId, query, topK: 6 });
        if (hits.length === 0) return 'No relevant knowledge found.';
        return hits
          .map((h, i) => `[${i + 1}] (${h.ownerType}) ${h.content}`)
          .join('\n');
      },
    };
  }

  private addConcept(): AgentTool {
    return {
      descriptor: {
        name: 'add_concept',
        description:
          'Add a concept/entity node to the knowledge graph so it is remembered and visualized.',
        source: 'builtin',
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
        },
      },
      execute: async (args, ctx) => {
        const label = String(args.label ?? '').trim();
        if (!label) return 'Error: label is required';
        ctx.onStep?.('Adding to graph…', label);
        const node = await this.graph.upsertNodeByLabel(
          ctx.userId,
          label,
          String(args.type ?? 'Concepts'),
        );
        return `Added concept "${node.label}" (id ${node.id}).`;
      },
    };
  }

  private rememberRelationship(): AgentTool {
    return {
      descriptor: {
        name: 'remember_relationship',
        description:
          'Record that two concepts are related, creating a link in the knowledge graph. Creates the concept nodes if they do not exist yet.',
        source: 'builtin',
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
        },
      },
      execute: async (args, ctx) => {
        const source = String(args.source ?? '').trim();
        const target = String(args.target ?? '').trim();
        if (!source || !target) return 'Error: source and target are required';
        ctx.onStep?.('Linking concepts…', `${source} → ${target}`);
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
