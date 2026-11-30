import { toneColor, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/**
 * Which two borders each bracket draws, and which corner radius it follows.
 * A lookup rather than four branches — adding a corner is one line.
 */
const CORNER_CLASSES: Record<Corner, string> = {
  tl: '-left-px -top-px border-l-2 border-t-2 rounded-tl-[var(--radius)]',
  tr: '-right-px -top-px border-r-2 border-t-2 rounded-tr-[var(--radius)]',
  bl: '-bottom-px -left-px border-b-2 border-l-2 rounded-bl-[var(--radius)]',
  br: '-bottom-px -right-px border-b-2 border-r-2 rounded-br-[var(--radius)]',
};

/**
 * The L-shaped corner brackets that mark every instrument panel.
 *
 * In the source design these were two pseudo-elements re-declared inline on ten
 * separate panels, each with its own copy of the border widths, the radius and
 * the accent colour. Here they are one component: a panel asks for the corners
 * it wants and the geometry is defined once.
 *
 * Purely decorative, so the wrapper is `aria-hidden` and never focusable. The
 * parent must be positioned — `HudPanel` always is.
 */
export function CornerFrame({
  corners = ['tl', 'br'],
  tone = 'accent',
  /** Bracket length in px. The header and footer rails use a longer 16px. */
  size = 14,
  /** Rails draw their brackets at full strength; panels at 85%. */
  strong = false,
  className,
}: {
  corners?: Corner[];
  tone?: Tone;
  size?: number;
  strong?: boolean;
  className?: string;
}) {
  const borderColor = toneColor(tone, strong ? 1 : 0.85);

  return (
    <span aria-hidden className={cn('pointer-events-none', className)}>
      {corners.map((corner) => (
        <span
          key={corner}
          className={cn('absolute block', CORNER_CLASSES[corner])}
          style={{ width: size, height: size, borderColor }}
        />
      ))}
    </span>
  );
}
