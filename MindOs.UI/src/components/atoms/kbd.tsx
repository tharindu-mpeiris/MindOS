import type { ReactNode } from 'react';

/** A keyboard key, rendered as the semantic `<kbd>` so assistive technology reads it as one. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-hud-line/25 bg-black/30 px-1 font-mono text-[9px] text-hud-text/70">
      {children}
    </kbd>
  );
}
