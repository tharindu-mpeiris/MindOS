import { z } from 'zod';
import { DEFAULT_CHAT_MODEL } from '../models';

export const createAgentSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(2_000).optional(),
  systemPrompt: z.string().max(20_000).default(''),
  // One definition of the free-tier chat model, in ../models.
  model: z.string().default(DEFAULT_CHAT_MODEL),
  tools: z.array(z.string().max(60)).max(50).default([]),
  config: z.record(z.unknown()).default({}),
});
export type CreateAgentInput = z.infer<typeof createAgentSchema>;

export const updateAgentSchema = createAgentSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdateAgentInput = z.infer<typeof updateAgentSchema>;

export const runAgentSchema = z.object({
  input: z.record(z.unknown()),
});
export type RunAgentInput = z.infer<typeof runAgentSchema>;

export const agentRunStatus = z.enum([
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
]);
export type AgentRunStatus = z.infer<typeof agentRunStatus>;

export interface AgentDTO {
  id: string;
  name: string;
  description: string | null;
  systemPrompt: string;
  model: string;
  tools: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStep {
  index: number;
  type: 'thought' | 'tool_call' | 'tool_result' | 'final';
  content: string;
  tool?: string;
}
