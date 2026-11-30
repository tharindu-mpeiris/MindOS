import { cn } from '@/lib/utils';

/**
 * The slow scanline sweeping down the HUD.
 *
 * Decorative motion only — the global `prefers-reduced-motion` rule stops it,
 * leaving a static band that carries no meaning either way. Transform-animated
 * so it composites on the GPU rather than repainting the page behind it.
 */
export function ScanOverlay({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-x-0 top-0 h-[120px] animate-hud-scan',
        'bg-gradient-to-b from-transparent via-signal/[0.05] to-transparent',
        className,
      )}
    />
  );
}
