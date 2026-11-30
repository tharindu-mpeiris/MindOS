import { cn } from '@/lib/utils';

/**
 * The survey grid behind the HUD.
 *
 * Purely decorative and `pointer-events-none`, so it never intercepts a click
 * meant for a panel above it. The pattern itself lives in the `.hud-grid`
 * component class — a CSS-defined background is cheaper than an SVG and
 * repaints without a layer.
 */
export function GridOverlay({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 hud-grid',
        className,
      )}
    />
  );
}
