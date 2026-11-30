'use client';

import { useEffect, useRef } from 'react';
import type { PathRelevance, SolutionPathDTO } from '@mindos/shared';
import { MetricValue } from '@/components/atoms/metric-value';
import { HudPanel } from '@/components/molecules/hud-panel';
import { Legend, type LegendItem } from '@/components/molecules/legend';
import { PATH_RELEVANCE_TONE, resolveToneChannels } from '@/lib/hud-tone';

const LEGEND: LegendItem[] = [
  { tone: 'ok', label: 'Relevant paths' },
  { tone: 'accent', label: 'Exploring' },
  { tone: 'idle', label: 'Pruned' },
];

/** Drift amplitude, in normalized units. Enough to breathe, not to mislead. */
const DRIFT = 0.012;

/**
 * The solution-path search space.
 *
 * Every node here is a real objective and every edge a real dependency — the
 * layout comes from the API (`domain/solution-path.ts`), which derives relevance
 * from each objective's status. The only thing this component invents is a slow
 * drift, so the graph reads as a live search rather than a static diagram; the
 * drift is bounded and deterministic per node, so nothing appears to move
 * between categories.
 *
 * Canvas rather than SVG: a mission's search space runs to dozens of nodes
 * redrawn every frame, and that is where canvas stops being the harder choice.
 */
export function SolutionPath({
  path,
  className,
}: {
  path: SolutionPathDTO;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Read through a ref inside the animation loop so new data does not tear down
  // and rebuild the loop on every socket message.
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Resolved once per resize: getComputedStyle in the draw loop would force a
    // style recalculation every frame.
    let palette: Record<PathRelevance, RelevancePalette>;
    const readPalette = () => {
      palette = {
        RELEVANT: paletteFor(canvas, 'RELEVANT'),
        EXPLORING: paletteFor(canvas, 'EXPLORING'),
        PRUNED: paletteFor(canvas, 'PRUNED'),
      };
    };

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      readPalette();
      if (reduced.matches) draw(0);
    };

    function draw(time: number) {
      const { nodes, edges } = pathRef.current;
      const w = canvas!.width;
      const h = canvas!.height;
      ctx!.clearRect(0, 0, w, h);

      // Position every node once per frame, then reuse for edges and dots.
      const positions = new Map<string, { x: number; y: number }>();
      nodes.forEach((node, i) => {
        // The phase offset is derived from the node's index, so a node's wobble
        // is stable across frames and identical after a reload.
        const phase = i * 1.7;
        const drift = reduced.matches ? 0 : DRIFT;
        positions.set(node.id, {
          x: (node.x + Math.cos(time * 0.0002 + phase) * drift) * w,
          y: (node.y + Math.sin(time * 0.00026 + phase) * drift) * h,
        });
      });

      ctx!.lineWidth = dpr;
      for (const edge of edges) {
        const from = positions.get(edge.sourceId);
        const to = positions.get(edge.targetId);
        if (!from || !to) continue;
        ctx!.beginPath();
        ctx!.strokeStyle = palette[edge.relevance].link;
        ctx!.moveTo(from.x, from.y);
        ctx!.lineTo(to.x, to.y);
        ctx!.stroke();
      }

      nodes.forEach((node, i) => {
        const at = positions.get(node.id);
        if (!at) return;
        const colors = palette[node.relevance];
        const pulse = reduced.matches
          ? 0.5
          : (Math.sin(time * 0.002 + i * 1.7) + 1) / 2;

        ctx!.beginPath();
        ctx!.fillStyle = colors.at(0.45 + pulse * 0.5);
        // Pruned nodes get no glow — that absence is what makes an abandoned
        // branch recede without having to shrink it.
        ctx!.shadowColor = colors.glow;
        ctx!.shadowBlur = (node.relevance === 'PRUNED' ? 0 : 8) * dpr;
        // Higher-scoring nodes are drawn larger, so the promising route reads
        // first even before colour is processed.
        ctx!.arc(at.x, at.y, (1.8 + node.score * 2.2) * dpr, 0, Math.PI * 2);
        ctx!.fill();
        ctx!.shadowBlur = 0;
      });
    }

    const observer = new ResizeObserver(resize);
    observer.observe(parent);
    resize();

    if (reduced.matches) {
      return () => observer.disconnect();
    }

    let raf = 0;
    const loop = (time: number) => {
      draw(time);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return (
    <HudPanel
      title="SOLUTION PATH ANALYSIS"
      trailing={
        <MetricValue size="sm" tone="ok">
          {path.relevantPct.toFixed(1)}% RELEVANT
        </MetricValue>
      }
      className={`flex flex-col overflow-hidden ${className ?? ''}`}
    >
      <div className="relative min-h-[60px] flex-1">
        <canvas ref={canvasRef} aria-hidden className="absolute inset-0" />
        {path.nodes.length === 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-[11px] text-hud-dim/40">
            No search space yet
          </p>
        )}
      </div>

      <Legend
        items={LEGEND}
        className="flex-none border-t border-hud-line/10 pt-2"
      />
    </HudPanel>
  );
}

interface RelevancePalette {
  /** The node fill at an arbitrary alpha — the pulse varies it per frame. */
  at: (alpha: number) => string;
  glow: string;
  link: string;
}

function paletteFor(element: Element, relevance: PathRelevance): RelevancePalette {
  const tone = PATH_RELEVANCE_TONE[relevance];
  const dim = relevance === 'PRUNED';
  // Resolved once here; `at` only interpolates the alpha, so the draw loop never
  // touches getComputedStyle.
  const channels = resolveToneChannels(element, tone);
  return {
    at: (alpha: number) => `hsl(${channels} / ${alpha.toFixed(2)})`,
    glow: `hsl(${channels} / 0.9)`,
    link: `hsl(${channels} / ${dim ? 0.1 : 0.16})`,
  };
}
