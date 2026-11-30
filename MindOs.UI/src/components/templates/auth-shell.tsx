import type { ReactNode } from 'react';
import { GridOverlay } from '@/components/atoms/grid-overlay';
import { MicroLabel } from '@/components/atoms/micro-label';
import { ScanOverlay } from '@/components/atoms/scan-overlay';

/**
 * The backdrop every unauthenticated screen sits on.
 *
 * The same ground, grid and scanline as Mission Control, so signing in looks
 * like the first screen of the product rather than a door in front of it. All
 * three layers are decorative and `pointer-events-none`, so none of them can
 * intercept a click meant for the card above.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden hud-ground">
      <GridOverlay />
      <ScanOverlay />

      <main className="relative flex flex-1 items-center justify-center px-4 py-10">
        {children}
      </main>

      <footer className="relative flex items-center justify-between px-6 pb-5">
        <MicroLabel size="sm">MindOS · Mission Control</MicroLabel>
        <MicroLabel size="sm">Authenticated access only</MicroLabel>
      </footer>
    </div>
  );
}
