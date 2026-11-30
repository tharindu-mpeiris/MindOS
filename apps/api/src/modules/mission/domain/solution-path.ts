import type { PathRelevance } from '@mindos/shared';
import type { ObjectiveLike, PhaseLike } from './mission-phase.machine';

/**
 * The solution-path search space.
 *
 * The design that specified this panel drew 26 nodes at random positions. Here
 * the graph *is* the mission: one node per objective, edges along the order
 * they must be attempted, and relevance read off each objective's status. So
 * the panel shows something true — which branches have paid off, which are
 * still open, and which were abandoned — and it updates itself as the pipeline
 * advances rather than needing a separate write path.
 *
 * Layout is deterministic: x from the phase, y from the objective's position
 * within it, plus a stable per-id offset. Random positions would jump on every
 * reload and make the panel read as noise.
 */

export interface PathNodeDraft {
  label: string;
  relevance: PathRelevance;
  x: number;
  y: number;
  score: number;
}

export interface PathEdgeDraft {
  sourceIndex: number;
  targetIndex: number;
  relevance: PathRelevance;
}

export interface SolutionPathDraft {
  nodes: PathNodeDraft[];
  edges: PathEdgeDraft[];
}

const RELEVANCE_BY_OBJECTIVE: Record<
  ObjectiveLike['status'],
  PathRelevance
> = {
  DONE: 'RELEVANT',
  RUNNING: 'EXPLORING',
  QUEUED: 'EXPLORING',
  FAILED: 'PRUNED',
};

const SCORE_BY_RELEVANCE: Record<PathRelevance, number> = {
  RELEVANT: 1,
  EXPLORING: 0.5,
  PRUNED: 0.1,
};

export function buildSolutionPath(
  phases: (PhaseLike & { label: string })[],
  objectives: (ObjectiveLike & { label: string })[],
): SolutionPathDraft {
  const ordered = [...phases].sort((a, b) => a.ordinal - b.ordinal);
  const nodes: PathNodeDraft[] = [];
  const edges: PathEdgeDraft[] = [];
  /** First and last node index each phase contributed, for the joins below. */
  const spans: ({ head: number; tail: number } | null)[] = [];

  ordered.forEach((phase, phaseIdx) => {
    const inPhase = objectives
      .filter((o) => o.phaseId === phase.id)
      .sort((a, b) => a.ordinal - b.ordinal);
    if (inPhase.length === 0) {
      spans.push(null);
      return;
    }

    const head = nodes.length;

    inPhase.forEach((objective, objIdx) => {
      const relevance = RELEVANCE_BY_OBJECTIVE[objective.status];
      nodes.push({
        label: objective.label,
        relevance,
        // Columns per phase, rows per objective, inset from the edges so nodes
        // are never clipped by the canvas border.
        x: 0.1 + (phaseIdx / Math.max(1, ordered.length - 1)) * 0.8,
        y: 0.12 + (objIdx / Math.max(1, inPhase.length - 1)) * 0.76,
        score: SCORE_BY_RELEVANCE[relevance],
      });

      if (objIdx > 0) {
        edges.push({
          sourceIndex: nodes.length - 2,
          targetIndex: nodes.length - 1,
          relevance,
        });
      }
    });

    spans.push({ head, tail: nodes.length - 1 });
  });

  // Join each phase's last objective to the next phase's first, so the graph
  // reads as one connected search rather than five detached columns. Phases
  // with no objectives contribute no span and are simply skipped over.
  for (let i = 0; i < spans.length - 1; i += 1) {
    const from = spans[i];
    const to = spans[i + 1];
    if (!from || !to) continue;

    const source = nodes[from.tail];
    const target = nodes[to.head];
    if (!source || !target) continue;

    edges.push({
      sourceIndex: from.tail,
      targetIndex: to.head,
      relevance: weaker(source.relevance, target.relevance),
    });
  }

  return { nodes, edges };
}

/** An edge is only as relevant as its least-relevant endpoint. */
function weaker(a: PathRelevance, b: PathRelevance): PathRelevance {
  const rank: Record<PathRelevance, number> = {
    PRUNED: 0,
    EXPLORING: 1,
    RELEVANT: 2,
  };
  return rank[a] <= rank[b] ? a : b;
}
