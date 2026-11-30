import { cn } from '@/lib/utils';
import { toneColor, type Tone } from '@/lib/hud-tone';

export interface LegendItem {
  tone: Tone;
  label: string;
}

/**
 * A colour key for a visualization.
 *
 * Generic over its items rather than hardcoding the solution-path's three
 * categories, so any future canvas panel gets a legend without a second copy of
 * this markup. Wraps rather than scrolls — a legend that needs a scrollbar has
 * too many categories to be readable anyway.
 */
export function Legend({
  items,
  className,
}: {
  items: readonly LegendItem[];
  className?: string;
}) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: toneColor(item.tone, 1) }}
          />
          <span className="text-[10.5px] text-hud-dim/50">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
