import {
  LOG_LEVEL_TONE,
  METRIC_TONE,
  OBJECTIVE_STATUS_TONE,
  PATH_RELEVANCE_TONE,
  PHASE_STATUS_TONE,
  SIGNAL_STATE_TONE,
  type Tone,
} from '@mindos/shared';

export type { Tone };

/**
 * The one place a semantic state becomes a color.
 *
 * The design this HUD came from wrote colors inline at every call site — the
 * same `#4ade80` appeared in the objective row, the signal chip, the pipeline
 * step, and the legend, with no way to know they meant the same thing. Here a
 * component takes a `Tone` and asks this module for classes. Re-tinting the
 * palette is a change to `globals.css`; no component is touched.
 *
 * Classes rather than style objects, so Tailwind's `<alpha-value>` support
 * still applies and the variants stay statically analyzable (a template string
 * like `text-${tone}` would be purged from the production build).
 */

interface ToneClasses {
  /** Foreground text. */
  text: string;
  /** Solid fill — dots, filled marks, meter segments. */
  bg: string;
  /** Translucent fill for row and chip backgrounds. */
  softBg: string;
  /** Border for chips and rows. */
  border: string;
  /** Emitter glow for live indicators. */
  glow: string;
  /** Raw `H S% L%` triple, for gradients and canvas that need a color value. */
  hsl: string;
}

const TONE_CLASSES: Record<Tone, ToneClasses> = {
  accent: {
    text: 'text-accent2',
    bg: 'bg-accent2',
    softBg: 'bg-accent2/10',
    border: 'border-accent2/40',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--accent-hsl)/0.7)]',
    hsl: 'var(--accent-hsl)',
  },
  ok: {
    text: 'text-state-ok',
    bg: 'bg-state-ok',
    softBg: 'bg-state-ok/10',
    border: 'border-state-ok/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-ok)/0.6)]',
    hsl: 'var(--state-ok)',
  },
  warn: {
    text: 'text-state-warn',
    bg: 'bg-state-warn',
    softBg: 'bg-state-warn/10',
    border: 'border-state-warn/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-warn)/0.6)]',
    hsl: 'var(--state-warn)',
  },
  danger: {
    text: 'text-state-danger',
    bg: 'bg-state-danger',
    softBg: 'bg-state-danger/10',
    border: 'border-state-danger/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-danger)/0.6)]',
    hsl: 'var(--state-danger)',
  },
  idle: {
    text: 'text-state-idle',
    bg: 'bg-state-idle/60',
    softBg: 'bg-state-idle/[0.06]',
    border: 'border-state-idle/25',
    glow: '',
    hsl: 'var(--state-idle)',
  },
  info: {
    text: 'text-state-info',
    bg: 'bg-state-info',
    softBg: 'bg-state-info/10',
    border: 'border-state-info/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-info)/0.6)]',
    hsl: 'var(--state-info)',
  },
};

export function tone(value: Tone): ToneClasses {
  return TONE_CLASSES[value];
}

/**
 * A CSS color for the tone, usable in gradients, canvas, and inline styles.
 * Alpha is applied through `hsl(… / a)` so one definition covers every opacity.
 */
export function toneColor(value: Tone, alpha = 1): string {
  return `hsl(${TONE_CLASSES[value].hsl} / ${alpha})`;
}

/**
 * A tone resolved to a literal color string, for `<canvas>`.
 *
 * Canvas does not resolve CSS custom properties — `ctx.fillStyle` with a
 * `var()` in it silently paints black. Reading the computed value keeps the
 * tokens as the single source of truth instead of forcing the canvas to carry
 * its own hardcoded palette, which is exactly the duplication this module
 * exists to prevent.
 *
 * Call it once per resize, not per frame: `getComputedStyle` forces a style
 * recalculation.
 */
export function resolveToneColor(
  element: Element,
  value: Tone,
  alpha = 1,
): string {
  return `hsl(${resolveToneChannels(element, value)} / ${alpha})`;
}

/**
 * The raw `H S% L%` channels for a tone.
 *
 * Resolve once per resize and interpolate the alpha yourself when a value
 * animates per frame — `resolveToneColor` in a draw loop would recalculate
 * styles sixty times a second.
 */
export function resolveToneChannels(element: Element, value: Tone): string {
  const variable = TONE_CLASSES[value].hsl.replace(/^var\(|\)$/g, '');
  const channels = getComputedStyle(element).getPropertyValue(variable).trim();
  // A missing variable would produce `hsl( / 1)`, which paints nothing. Falling
  // back to the idle grey keeps the visualization readable if a token is renamed.
  return channels || '215 20% 65%';
}

/**
 * Status → tone lookups, re-exported from the shared contracts.
 *
 * The classification lives in `@mindos/shared` so the API and the HUD agree on
 * what "DONE" means; this module only owns what a tone *looks like*.
 */
export {
  LOG_LEVEL_TONE,
  METRIC_TONE,
  OBJECTIVE_STATUS_TONE,
  PATH_RELEVANCE_TONE,
  PHASE_STATUS_TONE,
  SIGNAL_STATE_TONE,
};
