/**
 * Deduplication threshold.
 *
 * Above this cosine similarity a candidate memory is treated as the same fact
 * as an existing one. Without this, "I work at Acme" gets stored on every
 * mention and then dominates every subsequent retrieval, crowding out
 * everything else the user has told the assistant.
 */
export const DEDUP_COSINE_THRESHOLD = 0.92;

/**
 * Correction threshold.
 *
 * Similar enough to be about the same subject, but not identical — likely a
 * correction ("actually I moved to Globex"). These supersede rather than
 * duplicate, so the old fact stops being retrieved but stays auditable.
 */
export const SUPERSEDE_COSINE_THRESHOLD = 0.78;

export type DedupDecision =
  | { action: 'INSERT' }
  | { action: 'REINFORCE'; existingId: string }
  | { action: 'SUPERSEDE'; existingId: string };

export interface DedupCandidate {
  id: string;
  content: string;
  similarity: number;
}

/**
 * Decide what to do with a newly extracted memory given its nearest neighbours.
 *
 * `neighbours` must be sorted by descending similarity.
 */
export function decideDedup(
  candidateContent: string,
  neighbours: readonly DedupCandidate[],
): DedupDecision {
  const nearest = neighbours[0];
  if (!nearest) return { action: 'INSERT' };

  if (nearest.similarity >= DEDUP_COSINE_THRESHOLD) {
    // Same fact restated — bump importance/lastUsedAt instead of inserting.
    if (normalize(nearest.content) === normalize(candidateContent)) {
      return { action: 'REINFORCE', existingId: nearest.id };
    }
    // Near-identical wording. Still the same fact, but the new phrasing may be
    // more precise, so replace rather than silently keep the old one.
    return { action: 'SUPERSEDE', existingId: nearest.id };
  }

  if (nearest.similarity >= SUPERSEDE_COSINE_THRESHOLD) {
    return contradicts(candidateContent, nearest.content)
      ? { action: 'SUPERSEDE', existingId: nearest.id }
      : { action: 'INSERT' };
  }

  return { action: 'INSERT' };
}

/**
 * Contradiction detection for the ambiguous similarity band.
 *
 * Only explicit correction markers count. A shared-subject heuristic was tried
 * and removed: "the user enjoys hiking" and "the user enjoys cycling" share a
 * subject prefix but are perfectly compatible, and treating them as a
 * contradiction silently deletes something the user said.
 *
 * A wrong SUPERSEDE destroys data; a wrong INSERT just costs a row. So the
 * bias is firmly toward INSERT, and genuine semantic contradiction is left to
 * the extraction worker, which has a model available and can actually judge it.
 */
function contradicts(candidate: string, _existing: string): boolean {
  const c = normalize(candidate);
  const CORRECTION_MARKERS = [
    'actually',
    'no longer',
    'not anymore',
    'instead of',
    'used to',
    'i moved',
    'changed to',
    'correction',
  ];
  return CORRECTION_MARKERS.some((marker) => c.includes(marker));
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}
