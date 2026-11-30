import type { MemoryKind } from '../contracts/memory';

export interface ExtractedMemory {
  content: string;
  kind: MemoryKind;
  importance: number;
  confidence: number;
}

/**
 * Extraction prompt.
 *
 * Not every utterance produces a memory. Indiscriminate storage poisons
 * retrieval — after a few hundred turns of small talk, the genuinely useful
 * facts are outnumbered and stop surfacing. The criteria below are deliberately
 * narrow, and the model is told explicitly to return nothing when nothing
 * qualifies.
 */
export const EXTRACTION_PROMPT = `You extract durable facts worth remembering
about a user from a conversation turn.

Store ONLY:
- Stable facts about the user (role, employer, location, relationships)
- Explicit preferences ("I prefer X", "always do Y")
- Ongoing projects, goals or commitments
- Explicit "remember this" requests
- Corrections of something previously stated

Do NOT store:
- Questions the user asked
- Transient context ("I'm tired today")
- Small talk or pleasantries
- Anything the assistant said about itself
- Facts about the world rather than the user

Return JSON only, in this exact shape:
{"memories":[{"content":"...","kind":"SEMANTIC","importance":0.0,"confidence":0.0}]}

kind: SEMANTIC (facts), EPISODIC (events), PROCEDURAL (how-to / preferences).
importance: 0..1 — how much this should influence future conversations.
confidence: 0..1 — how certain you are this is a durable fact.

If nothing qualifies, return {"memories":[]}. An empty result is the correct
and common answer.`;

/** Below this confidence a candidate is discarded rather than stored. */
export const MIN_CONFIDENCE = 0.6;

/** Content shorter than this cannot carry a useful fact. */
const MIN_CONTENT_LENGTH = 8;
const MAX_CONTENT_LENGTH = 500;

/** Cap per turn — a model returning 30 "memories" has misunderstood. */
const MAX_PER_TURN = 5;

const VALID_KINDS: ReadonlySet<string> = new Set([
  'SEMANTIC',
  'EPISODIC',
  'PROCEDURAL',
]);

/**
 * Parse and sanitise a model extraction response.
 *
 * Defensive throughout: this is model output, so every field is treated as
 * untrusted. A malformed response yields an empty list rather than throwing —
 * failing a background job over bad JSON helps nobody.
 */
export function parseExtraction(raw: string): ExtractedMemory[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(raw));
  } catch {
    return [];
  }

  if (typeof parsed !== 'object' || parsed === null) return [];
  const candidates = (parsed as { memories?: unknown }).memories;
  if (!Array.isArray(candidates)) return [];

  const out: ExtractedMemory[] = [];

  for (const entry of candidates) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;

    const content =
      typeof item.content === 'string' ? item.content.trim() : '';
    if (
      content.length < MIN_CONTENT_LENGTH ||
      content.length > MAX_CONTENT_LENGTH
    ) {
      continue;
    }

    const kind =
      typeof item.kind === 'string' && VALID_KINDS.has(item.kind)
        ? (item.kind as MemoryKind)
        : 'SEMANTIC';

    const confidence = clamp01(toNumber(item.confidence, 0.8));
    if (confidence < MIN_CONFIDENCE) continue;

    out.push({
      content,
      kind,
      importance: clamp01(toNumber(item.importance, 0.5)),
      confidence,
    });

    if (out.length >= MAX_PER_TURN) break;
  }

  return out;
}

/** Models often wrap JSON in a fenced block despite being told not to. */
function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  return fenced?.[1] ?? trimmed;
}

function toNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
