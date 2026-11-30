import { cn } from '@/lib/utils';

/**
 * The indeterminate activity ring.
 *
 * A bordered element rather than an SVG: one rotating box composites on the GPU
 * and needs no markup the screen reader has to be told to ignore. The label is
 * carried by the parent, which knows what is loading — so this is `aria-hidden`
 * and the caller supplies the announcement.
 */
export function Spinner({
  size = 16,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block shrink-0 animate-hud-spin rounded-full',
        'border-2 border-current border-t-transparent',
        className,
      )}
      style={{
        width: size,
        height: size,
        // Faster than the HUD's 12s instrument sweep: a spinner that slow reads
        // as a stall rather than as progress.
        ['--hud-spin-speed' as string]: '0.7s',
      }}
    />
  );
}
