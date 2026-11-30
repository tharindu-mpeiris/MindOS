import { cn } from '@/lib/utils';

/**
 * The MINDOS wordmark.
 *
 * The only place Manrope appears alongside the orb legend — body copy stays on
 * the sans stack. The letter-spacing is part of the mark, not a typographic
 * preference, so it lives here rather than at each call site.
 */
export function Wordmark({
  size = 'md',
  className,
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'font-brand font-bold uppercase leading-none tracking-[0.22em] text-hud-strong',
        size === 'sm' && 'text-sm',
        size === 'md' && 'text-xl',
        size === 'lg' && 'text-3xl',
        className,
      )}
    >
      Mind
      {/* The second syllable carries the accent, which is what makes the mark
          re-tint with the rest of the HUD. */}
      <span className="text-accent2">OS</span>
    </span>
  );
}
