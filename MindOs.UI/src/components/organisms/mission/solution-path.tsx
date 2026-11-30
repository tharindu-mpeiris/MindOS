import { MicroLabel } from '@/components/atoms/micro-label';
import { HudPanel } from '@/components/molecules/hud-panel';
import { toneColor } from '@/lib/hud-tone';
import { PATH_RELEVANCE_TONE } from '@/features/mission/mission-tone';
import type { SolutionPath as SolutionPathData } from '@/features/mission/types';

/**
 * The solution-path search space.
 *
 * SVG with the server's normalised 0–1 coordinates mapped into a viewBox, so
 * the panel resizes without the server knowing anything about its dimensions
 * and without a layout pass per frame.
 *
 * Edges are drawn before nodes so a node always sits on top of the lines
 * reaching it, and pruned branches are drawn at low opacity rather than removed
 * — seeing what was ruled out is most of what this panel is for.
 */
export function SolutionPath({ path }: { path: SolutionPathData }) {
  const nodeById = new Map(path.nodes.map((node) => [node.id, node]));

  return (
    <HudPanel label="Solution path" contentClassName="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <MicroLabel size="sm">Relevant routes</MicroLabel>
        <span className="font-mono text-[11px] tabular-nums text-state-ok">
          {path.relevantPct}%
        </span>
      </div>

      {path.nodes.length === 0 ? (
        <p className="text-[12px] text-hud-text/40">
          No candidate routes yet. The analyze phase populates this.
        </p>
      ) : (
        <svg
          viewBox="0 0 100 60"
          preserveAspectRatio="none"
          className="h-44 w-full"
          role="img"
          aria-label={`Solution path with ${String(path.nodes.length)} candidate routes, ${String(path.relevantPct)} per cent relevant`}
        >
          {path.edges.map((edge) => {
            const source = nodeById.get(edge.sourceId);
            const target = nodeById.get(edge.targetId);

            // An edge whose endpoints are not in this snapshot is skipped
            // rather than drawn to the origin, which would streak a line
            // across the panel.
            if (source === undefined || target === undefined) {
              return null;
            }

            return (
              <line
                key={edge.id}
                x1={source.x * 100}
                y1={source.y * 60}
                x2={target.x * 100}
                y2={target.y * 60}
                stroke={toneColor(PATH_RELEVANCE_TONE[edge.relevance], 0.35)}
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}

          {path.nodes.map((node) => (
            <circle
              key={node.id}
              cx={node.x * 100}
              cy={node.y * 60}
              r="1.4"
              fill={toneColor(
                PATH_RELEVANCE_TONE[node.relevance],
                node.relevance === 'PRUNED' ? 0.3 : 0.9,
              )}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      )}
    </HudPanel>
  );
}
