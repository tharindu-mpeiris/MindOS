import type { ReactNode } from 'react';
import { CornerFrame, type Corner } from '@/components/atoms/corner-frame';
import { MicroLabel } from '@/components/atoms/micro-label';
import type { Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/**
 * The instrument panel every surface in the HUD is built from.
 *
 * The gradient, hairline, radius and blur live in the `.hud-panel` class; this
 * component adds the corner brackets and the optional mono caption. One
 * component wears the recipe, so a panel cannot drift from its neighbours.
 *
 * Always positioned, because `CornerFrame` places its brackets absolutely.
 */
export function HudPanel({
  children,
  /** The mono micro-caption above the content. */
  label,
  /** Which corners draw brackets. */
  corners = ['tl', 'br'],
  tone = 'accent',
  className,
  contentClassName,
}: {
  children: ReactNode;
  label?: string;
  corners?: Corner[];
  tone?: Tone;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section className={cn('relative hud-panel', className)}>
      <CornerFrame corners={corners} tone={tone} />

      {label !== undefined && (
        <header className="border-b border-hud-line/15 px-5 pb-2.5 pt-4">
          <MicroLabel as="h2">{label}</MicroLabel>
        </header>
      )}

      <div className={cn('p-5', contentClassName)}>{children}</div>
    </section>
  );
}
