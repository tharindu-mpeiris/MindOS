import { z } from 'zod';

export const createNodeSchema = z.object({
  label: z.string().min(1).max(200),
  type: z.string().max(40).default('concept'),
  data: z.record(z.unknown()).default({}),
});
export type CreateNodeInput = z.infer<typeof createNodeSchema>;

export const createEdgeSchema = z.object({
  sourceId: z.string().uuid(),
  targetId: z.string().uuid(),
  relation: z.string().max(60).default('related_to'),
  weight: z.number().min(0).max(1).default(1),
});
export type CreateEdgeInput = z.infer<typeof createEdgeSchema>;

export interface GraphNodeDTO {
  id: string;
  label: string;
  type: string;
  data: Record<string, unknown>;
}

export interface GraphEdgeDTO {
  id: string;
  sourceId: string;
  targetId: string;
  relation: string;
  weight: number;
}

export interface GraphCategory {
  type: string;
  count: number;
}

export interface GraphDTO {
  nodes: GraphNodeDTO[];
  edges: GraphEdgeDTO[];
  categories: GraphCategory[];
}

/** Canonical category keys used across the graph (drive colors in the UI). */
export const GRAPH_CATEGORIES = [
  'Router',
  'Wiki',
  'Concepts',
  'Suites',
  'Skills',
  'Tools',
  'Worlds',
  'Notes',
  'Files',
] as const;
export type GraphCategoryKey = (typeof GRAPH_CATEGORIES)[number];
