/**
 * Free-tier request budgets.
 *
 * The model *identifiers* live in `@mindos/shared` (see its `models.ts`):
 * they appear in the `Agent` row, in API request bodies, and on the Mission
 * Control identity panel, so they have to be importable from the browser —
 * which anything importing this package cannot be, because it pulls in
 * `@google/genai`. They are re-exported here so server code can keep getting
 * every model constant from one module.
 *
 * The budgets below stay here: they are an operational property of talking to
 * Gemini, not part of any contract.
 */

export {
  DEFAULT_CHAT_MODEL,
  DEFAULT_UTILITY_MODEL,
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
} from '@mindos/shared';

/**
 * Free-tier request budgets, per model, as of the current published limits.
 *
 * Deliberately set a little below the documented ceiling: the quota is
 * enforced server-side across every process sharing the key, and hitting it
 * mid-utterance is a far worse outcome than briefly queueing.
 */
export interface ModelBudget {
  /** Requests per minute. */
  rpm: number;
  /** Requests per day. */
  rpd: number;
}

const FREE_TIER_BUDGETS: Record<string, ModelBudget> = {
  'gemini-3.5-flash': { rpm: 8, rpd: 200 },
  'gemini-3.5-flash-lite': { rpm: 12, rpd: 800 },
  'gemini-3.5-pro': { rpm: 4, rpd: 80 },
  'gemini-embedding-001': { rpm: 90, rpd: 900 },
};

/** Conservative fallback for a model we have no published numbers for. */
const UNKNOWN_MODEL_BUDGET: ModelBudget = { rpm: 5, rpd: 100 };

export function budgetFor(model: string): ModelBudget {
  return FREE_TIER_BUDGETS[model] ?? UNKNOWN_MODEL_BUDGET;
}

/**
 * Task type for an embedding call.
 *
 * Query and document embeddings are asymmetric in this model family: embedding
 * a question with `RETRIEVAL_DOCUMENT` measurably degrades recall, so the call
 * site must always say which side it is on.
 */
export type EmbeddingTaskType =
  | 'RETRIEVAL_QUERY'
  | 'RETRIEVAL_DOCUMENT'
  | 'SEMANTIC_SIMILARITY'
  | 'CLASSIFICATION'
  | 'CLUSTERING';
