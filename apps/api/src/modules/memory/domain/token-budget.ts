/**
 * Token budgeting for turn context.
 *
 * Voice uses a tighter budget than text. Longer context raises time-to-first-
 * token, and in conversation that is felt directly — the pause before the agent
 * speaks. Text can afford more context because nobody is sitting in silence.
 */
export const BUDGETS = {
  voice: 6_000,
  text: 16_000,
} as const;

export type Modality = keyof typeof BUDGETS;

/**
 * Share of the budget per tier. Truncation removes from the lowest-priority
 * tier first. Recent turns are never truncated — conversational coherence
 * depends on them, and losing them breaks follow-ups entirely.
 */
export const TIER_SHARE = {
  recentTurns: 0.25,
  documents: 0.35,
  memories: 0.15,
  summary: 0.25,
} as const;

export interface BudgetedItem {
  content: string;
  /** Higher wins when the tier must be truncated. */
  score: number;
  id?: string;
}

export interface FitResult<T extends BudgetedItem> {
  kept: T[];
  dropped: number;
  tokens: number;
}

/**
 * Approximate token count.
 *
 * ~4 characters per token is a well-known English approximation. It is used
 * only for budgeting, where being slightly conservative is fine and an exact
 * tokenizer would add a dependency and CPU cost to the critical path.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Fit items into a token allowance, highest score first.
 *
 * Items are sorted by score so truncation drops the least relevant, not simply
 * the last-retrieved.
 */
export function fitToBudget<T extends BudgetedItem>(
  items: readonly T[],
  maxTokens: number,
): FitResult<T> {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const kept: T[] = [];
  let tokens = 0;

  for (const item of sorted) {
    const cost = estimateTokens(item.content);
    if (tokens + cost > maxTokens) continue;
    kept.push(item);
    tokens += cost;
  }

  return { kept, dropped: items.length - kept.length, tokens };
}

export function tierAllowance(modality: Modality, tier: keyof typeof TIER_SHARE): number {
  return Math.floor(BUDGETS[modality] * TIER_SHARE[tier]);
}
