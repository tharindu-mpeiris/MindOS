'use client';

import { Toaster } from 'sonner';
import type { ReactNode } from 'react';
import { QueryProvider } from '@/providers/query-provider';

/**
 * App-wide client providers. MindOS Agent is dark-only — there is no theme
 * provider; the single token set in globals.css is the theme.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      {children}
      <Toaster
        theme="dark"
        position="bottom-center"
        toastOptions={{ className: 'glass glass-edge border border-white/10' }}
      />
    </QueryProvider>
  );
}
