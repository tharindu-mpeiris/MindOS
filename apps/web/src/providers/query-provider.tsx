'use client';

import { useState, type ReactNode } from 'react';
import {
  QueryClient,
  QueryClientProvider,
  type QueryClientConfig,
} from '@tanstack/react-query';
import { ApiRequestError } from '@/lib/api';

/**
 * Defaults tuned for a realtime app.
 *
 * The socket is the invalidation signal, so aggressive polling and
 * refetch-on-focus are pure waste — the cache is kept fresh by pushes, not by
 * the client guessing. Client errors are never retried: a 400 will still be a
 * 400 on the third attempt, and retrying it just delays the error the user
 * needs to see.
 */
export const queryConfig: QueryClientConfig = {
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (
          error instanceof ApiRequestError &&
          error.status >= 400 &&
          error.status < 500
        ) {
          return false;
        }
        return failureCount < 2;
      },
    },
    mutations: {
      retry: false,
    },
  },
};

export function QueryProvider({ children }: { children: ReactNode }) {
  // Created in state, not module scope: a module-level client would be shared
  // across requests during SSR and leak one user's data into another's render.
  const [client] = useState(() => new QueryClient(queryConfig));

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
