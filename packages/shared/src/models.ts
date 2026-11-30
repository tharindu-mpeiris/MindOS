/**
 * Gemini model identifiers.
 *
 * These live in `@mindos/shared` rather than in `@mindos/gemini` because they
 * are contract-level values, not SDK details: they appear in the `Agent` row,
 * in the create-agent request body, and on the Mission Control identity panel.
 * `@mindos/gemini` pulls in `@google/genai`, so anything that imports from it
 * cannot run in the browser — which is why the ids could not simply be read
 * from there and were, until now, retyped as string literals in three places.
 *
 * `@mindos/gemini` re-exports these alongside its free-tier budgets, so server
 * code can keep importing model constants from one module.
 */

/**
 * Conversational model. `flash` rather than `pro` is a deliberate free-tier
 * choice: it is the tier with a usable RPM allowance, and for a voice assistant
 * time-to-first-token matters more than reasoning depth on most turns.
 */
export const DEFAULT_CHAT_MODEL = 'gemini-3.5-flash';

/**
 * Extraction/summarisation model. These run off the critical path in the
 * worker, are pure classification, and are the highest-volume calls in the
 * system — so they get the cheapest model with the largest free allowance.
 */
export const DEFAULT_UTILITY_MODEL = 'gemini-3.5-flash-lite';

export const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

/**
 * Embedding width.
 *
 * `gemini-embedding-001` is trained with Matryoshka representation learning,
 * so a 768-dim prefix retains almost all of the retrieval quality of the full
 * 3072 while quartering storage and index size. That trade is strongly
 * correct at second-brain corpus sizes.
 *
 * Changing this invalidates every stored vector. See
 * `packages/database/scripts/reembed.ts`.
 */
export const EMBEDDING_DIMENSIONS = 768;
