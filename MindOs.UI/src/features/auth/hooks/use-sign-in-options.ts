import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { authApi } from '@/features/auth/api/auth.api';
import { authKeys } from '@/features/auth/api/keys';
import type { SignInOptions } from '@/features/auth/types';

/**
 * Which sign-in buttons the login page should render.
 *
 * Cached for the session: the answer comes from server configuration, which
 * cannot change while the page is open. Retried once, because this is the one
 * request standing between the user and being able to do anything — a single
 * dropped packet should not leave them looking at an error.
 */
export function useSignInOptions(): UseQueryResult<SignInOptions> {
  return useQuery({
    queryKey: authKeys.signInOptions(),
    queryFn: authApi.getSignInOptions,
    staleTime: Infinity,
    retry: 1,
  });
}
