import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { env } from '@/lib/env';
import { ApiError } from '@/lib/api-error';

/**
 * Builds the query client.
 *
 * Created inside a component via `useState` rather than at module scope: a
 * module-level client is shared across every render of every test and leaks
 * cache between them, and in a future server-rendered build it would be shared
 * across requests.
 */
function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // The API client already refreshes and retries a 401 transparently, so
        // anything that still arrives as an error here is either a real
        // failure or an ended session. Retrying a 4xx would only delay telling
        // the user.
        retry: (failureCount, error) => {
          if (error instanceof ApiError && error.status < 500) {
            return false;
          }

          return failureCount < 2;
        },

        // The HUD is driven by server push, not polling: a hub pushes a delta
        // and the cache is updated from it. Refetching on focus would re-pull
        // data that is already current.
        refetchOnWindowFocus: false,

        staleTime: 30_000,
      },

      mutations: {
        // A mutation is a user-initiated write. Retrying one automatically can
        // repeat a side effect, so it is left to the caller.
        retry: false,
      },
    },
  });
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);

  return (
    <QueryClientProvider client={client}>
      {children}
      {env.enableQueryDevtools && <QueryDevtools />}
    </QueryClientProvider>
  );
}

/**
 * The devtools panel, code-split so it stays out of the production bundle.
 *
 * `lazy` rather than a static import: a static one would ship the panel to
 * every user even with the flag off, because the bundler cannot prove the
 * branch is dead. Wrapped in Suspense with no fallback, since a developer tool
 * appearing a frame late needs no placeholder.
 */
const LazyDevtools = lazy(async () => {
  const module = await import('@tanstack/react-query-devtools');

  return { default: module.ReactQueryDevtools };
});

function QueryDevtools() {
  return (
    <Suspense fallback={null}>
      <LazyDevtools initialIsOpen={false} />
    </Suspense>
  );
}
