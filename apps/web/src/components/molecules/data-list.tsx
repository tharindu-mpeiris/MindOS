import { cn } from '@/lib/utils';

/**
 * A keyed list with a built-in empty state.
 *
 * Small, but it removes a pattern that would otherwise be re-written in nine
 * organisms: `items.length === 0 ? <empty/> : items.map(...)`. Each of those
 * copies is a chance to forget the empty branch, and a HUD panel that renders
 * as a blank rectangle when its data has not arrived looks broken rather than
 * idle.
 *
 * Generic over the item type, so `renderItem` stays fully typed at every call
 * site — no `any`, no per-list wrapper component.
 */
export function DataList<T>({
  items,
  renderItem,
  keyOf,
  /** Shown instead of the list when `items` is empty. */
  empty,
  as: Tag = 'div',
  className,
}: {
  items: readonly T[];
  renderItem: (item: T, index: number) => React.ReactNode;
  /** Stable identity. Defaults to the index for anonymous rows. */
  keyOf?: (item: T, index: number) => string | number;
  empty?: React.ReactNode;
  as?: 'div' | 'ul';
  className?: string;
}) {
  if (items.length === 0) {
    return empty ? (
      <div
        className={cn(
          'flex items-center justify-center py-4 text-[11px] text-hud-dim/40',
          className,
        )}
      >
        {empty}
      </div>
    ) : null;
  }

  return (
    <Tag className={className}>
      {items.map((item, index) => (
        <Fragmentish key={keyOf?.(item, index) ?? index}>
          {renderItem(item, index)}
        </Fragmentish>
      ))}
    </Tag>
  );
}

/**
 * Applies the key without adding a DOM node.
 *
 * `renderItem` returns whatever markup the caller wants — often a flex row that
 * must stay a direct child of the list's flex container. Wrapping it in a
 * `<div>` to hold the key would silently break every one of those layouts.
 */
function Fragmentish({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
