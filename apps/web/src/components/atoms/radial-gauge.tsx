import { cn } from '@/lib/utils';
import { tone as toneClasses, toneColor, type Tone } from '@/lib/hud-tone';

/**
 * Optional decoration rings, composed rather than baked into variants.
 *
 * `dashed` and `solid` are the same slowly-rotating outer ring in the two
 * treatments the design uses: dashed on the hyperfocus dial, solid on the
 * mission radar. Passing both is meaningless — `dashed` wins.
 */
export type GaugeRing = 'dashed' | 'solid' | 'inner' | 'crosshair';

/**
 * The conic-gradient dial used everywhere the HUD shows a proportion.
 *
 * Six places in the source design drew this by hand: the hyperfocus dial, the
 * three gauge cards, the mission radar, and the header beacon's outer ring.
 * Each carried its own copy of the `mask: radial-gradient(...)` donut trick —
 * the fiddliest part, and the one most likely to drift.
 *
 * The mask is what makes it a ring rather than a pie: the conic gradient fills
 * the whole circle and the mask punches out the middle. `-webkit-mask` is
 * required alongside it for Safari.
 */
export function RadialGauge({
  value,
  label,
  tone = 'accent',
  size = 56,
  /**
   * Ring thickness as a fraction of the mask's half-diagonal (see `inner`
   * below). 0.38 reproduces the design's 62% stop; values under ~0.29 render
   * nothing.
   */
  thickness = 0.38,
  rings = [],
  /** Seconds per rotation for the `dashed` / `solid` outer ring. */
  spinSeconds = 12,
  ariaLabel,
  className,
}: {
  value: number;
  label?: React.ReactNode;
  tone?: Tone;
  size?: number;
  thickness?: number;
  rings?: GaugeRing[];
  spinSeconds?: number;
  ariaLabel?: string;
  className?: string;
}) {
  const pct = clampPct(value);
  const filled = toneColor(tone, 1);
  const track = toneColor('idle', 0.12);
  // A `radial-gradient(circle, …)` sizes itself to the *farthest corner* by
  // default, so 100% is the half-diagonal — not the radius of the visible disc,
  // which sits at 71%. The stop is therefore `(1 - thickness) * 100`; halving it
  // punches a hole less than half the intended radius and the ring renders as a
  // near-solid pie that swallows the centre label.
  //
  // The consequence of that sizing is that any `thickness` below ~0.29 puts the
  // hole outside the disc entirely and the arc disappears.
  //
  // The 2% gap between the two stops keeps the ring's inner edge from aliasing.
  const inner = Math.round((1 - thickness) * 100);
  const mask = `radial-gradient(circle, transparent ${inner}%, #000 ${inner + 2}%)`;

  return (
    <div
      className={cn('relative flex flex-none items-center justify-center', className)}
      style={{ width: size, height: size }}
      {...(ariaLabel
        ? {
            role: 'meter',
            'aria-label': ariaLabel,
            'aria-valuenow': Math.round(pct),
            'aria-valuemin': 0,
            'aria-valuemax': 100,
          }
        : { 'aria-hidden': true })}
    >
      {(rings.includes('dashed') || rings.includes('solid')) && (
        <span
          aria-hidden
          className={cn(
            'absolute inset-0 animate-hud-spin rounded-full border',
            rings.includes('dashed') && 'border-dashed',
          )}
          style={
            {
              // The solid ring reads as a heavier stroke at the same alpha, so
              // it is given slightly less of it — matching the design, where the
              // radar's ring is the quieter of the two despite being unbroken.
              borderColor: toneColor(tone, rings.includes('dashed') ? 0.3 : 0.35),
              '--hud-spin-speed': `${spinSeconds}s`,
            } as React.CSSProperties
          }
        />
      )}
      {rings.includes('inner') && (
        <span
          aria-hidden
          className="absolute inset-[15%] rounded-full border"
          style={{ borderColor: toneColor(tone, 0.35) }}
        />
      )}
      {rings.includes('crosshair') && (
        <>
          <span
            aria-hidden
            className="absolute inset-y-0 left-1/2 w-px"
            style={{ backgroundColor: toneColor(tone, 0.25) }}
          />
          <span
            aria-hidden
            className="absolute inset-x-0 top-1/2 h-px"
            style={{ backgroundColor: toneColor(tone, 0.25) }}
          />
        </>
      )}

      <div
        aria-hidden
        className="absolute inset-0 rounded-full transition-[background] duration-500 ease-out"
        style={{
          background: `conic-gradient(${filled} ${pct}%, ${track} 0)`,
          mask,
          WebkitMask: mask,
        }}
      />

      {label !== undefined && (
        <span
          className={cn(
            'relative font-mono text-[13px] font-bold leading-none',
            toneClasses(tone).text,
          )}
        >
          {label}
        </span>
      )}
    </div>
  );
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}
