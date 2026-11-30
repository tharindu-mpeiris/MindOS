/**
 * The one place a semantic state becomes a colour.
 *
 * The design this HUD came from wrote colours inline at every call site — the
 * same `#4ade80` appeared in the objective row, the signal chip, the pipeline
 * step and the legend, with no way to know they meant the same thing. Here a
 * component takes a `Tone` and asks this module for classes. Re-tinting the
 * palette is a change to `globals.css`; no component is touched.
 *
 * Classes rather than style objects, so the variants stay statically
 * analysable — a template string like `text-${tone}` would be dropped from the
 * production build.
 */

export const TONES = ['accent', 'ok', 'warn', 'danger', 'idle', 'info'] as const;

export type Tone = (typeof TONES)[number];

interface ToneClasses {
  /** Foreground text. */
  readonly text: string;
  /** Solid fill — dots, filled marks, meter segments. */
  readonly bg: string;
  /** Translucent fill for row and chip backgrounds. */
  readonly softBg: string;
  /** Border for chips and rows. */
  readonly border: string;
  /** Emitter glow for live indicators. */
  readonly glow: string;
  /** Raw `H S% L%` triple, for gradients and canvas that need a colour value. */
  readonly channels: string;
}

const TONE_CLASSES: Record<Tone, ToneClasses> = {
  accent: {
    text: 'text-accent2',
    bg: 'bg-accent2',
    softBg: 'bg-accent2/10',
    border: 'border-accent2/40',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--accent-hsl)/0.7)]',
    channels: 'var(--accent-hsl)',
  },
  ok: {
    text: 'text-state-ok',
    bg: 'bg-state-ok',
    softBg: 'bg-state-ok/10',
    border: 'border-state-ok/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-ok)/0.6)]',
    channels: 'var(--state-ok)',
  },
  warn: {
    text: 'text-state-warn',
    bg: 'bg-state-warn',
    softBg: 'bg-state-warn/10',
    border: 'border-state-warn/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-warn)/0.6)]',
    channels: 'var(--state-warn)',
  },
  danger: {
    text: 'text-state-danger',
    bg: 'bg-state-danger',
    softBg: 'bg-state-danger/10',
    border: 'border-state-danger/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-danger)/0.6)]',
    channels: 'var(--state-danger)',
  },
  idle: {
    text: 'text-state-idle',
    bg: 'bg-state-idle/60',
    softBg: 'bg-state-idle/[0.06]',
    border: 'border-state-idle/25',
    glow: '',
    channels: 'var(--state-idle)',
  },
  info: {
    text: 'text-state-info',
    bg: 'bg-state-info',
    softBg: 'bg-state-info/10',
    border: 'border-state-info/35',
    glow: 'shadow-[0_0_12px_3px_hsl(var(--state-info)/0.6)]',
    channels: 'var(--state-info)',
  },
};

/** The class set for a tone. */
export function tone(value: Tone): ToneClasses {
  return TONE_CLASSES[value];
}

/**
 * A CSS colour for the tone, usable in gradients and inline styles.
 *
 * Alpha is applied through `hsl(… / a)` so one definition covers every opacity,
 * and the channels stay a `var()` so a re-tint further up the tree reaches it.
 */
export function toneColor(value: Tone, alpha = 1): string {
  return `hsl(${TONE_CLASSES[value].channels} / ${String(alpha)})`;
}
