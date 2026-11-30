import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  refreshAccessToken,
  setAccessToken,
  setSessionEndedListener,
} from '@/lib/api-client';
import type { ApiError } from '@/lib/api-error';
import { authApi } from '@/features/auth/api/auth.api';
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
} from '@/features/auth/auth-context';
import type {
  AuthenticationResult,
  AuthProvider as AuthProviderName,
  CurrentUser,
  SessionStatus,
} from '@/features/auth/types';

/**
 * Owns the session: bootstraps it on load, exposes it, and tears it down.
 *
 * One place decides whether someone is signed in. The alternative — each route
 * checking for itself — produces a different answer per route while a refresh
 * is in flight.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const [status, setStatus] = useState<AuthStatus>('initialising');
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [endedReason, setEndedReason] = useState<ApiError | null>(null);

  /**
   * Guards the bootstrap against React's development double-invoke, which
   * would otherwise fire two refreshes — and because each refresh rotates the
   * token, the second would present an already-rotated one and trip the
   * server's replay detection.
   */
  const bootstrapped = useRef(false);

  /**
   * Whether a session was ever established in this page's lifetime.
   *
   * Decides whether an ended session is worth explaining. A failed refresh on a
   * cold load is the ordinary case — nobody is signed in yet — and showing
   * "sign-in failed" to a first-time visitor who has done nothing is wrong. The
   * same failure after the user *was* signed in is an expiry, and that does
   * deserve a message.
   */
  const wasAuthenticated = useRef(false);

  const clearSession = useCallback(
    (reason: ApiError | null) => {
      setAccessToken(null);
      setUser(null);
      setSession(null);
      setEndedReason(wasAuthenticated.current ? reason : null);
      setStatus('anonymous');

      wasAuthenticated.current = false;

      // Drop every cached query. Leaving them would show the next person to
      // sign in the previous user's data until each query refetched.
      queryClient.clear();
    },
    [queryClient],
  );

  /**
   * Makes a refresh or sign-in response the current session.
   *
   * Both responses carry the user and the session, so establishing one costs a
   * single request rather than that request followed by a /me call.
   */
  const adoptSession = useCallback((result: AuthenticationResult) => {
    setAccessToken(result.accessToken);
    setUser(result.user);
    setSession(result.session);
    setEndedReason(null);
    setStatus('authenticated');

    wasAuthenticated.current = true;
  }, []);

  const loadSession = useCallback(async () => {
    const refreshed = await refreshAccessToken<AuthenticationResult>();

    if (refreshed === null) {
      // refreshAccessToken reports an ended session through the listener
      // below, so there is nothing to clear here that it has not cleared.
      setStatus((current) => (current === 'initialising' ? 'anonymous' : current));
      return;
    }

    adoptSession(refreshed);
  }, [adoptSession]);

  const signInWithIdToken = useCallback(
    async (provider: AuthProviderName, idToken: string) => {
      adoptSession(await authApi.signInWithIdToken(provider, idToken));
    },
    [adoptSession],
  );

  // Registered before the bootstrap runs, so a refresh that fails during
  // start-up is reported through the same path as one that fails later.
  useEffect(() => {
    setSessionEndedListener((reason) => {
      clearSession(reason);
    });

    return () => {
      setSessionEndedListener(null);
    };
  }, [clearSession]);

  useEffect(() => {
    if (bootstrapped.current) {
      return;
    }

    bootstrapped.current = true;

    void loadSession().catch(() => {
      // A transport failure during bootstrap is not an ended session: the user
      // may simply be offline. Land on anonymous so the login page renders,
      // and let them retry rather than showing a spinner forever.
      setStatus('anonymous');
    });
  }, [loadSession]);

  const signOut = useCallback(
    async (everywhere = false) => {
      try {
        await authApi.signOut(everywhere);
      } finally {
        // Local state is cleared whether or not the call succeeded. A user who
        // asked to sign out must not be left looking at a signed-in UI because
        // the network dropped.
        clearSession(null);
      }
    },
    [clearSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      session,
      endedReason,
      signInWithIdToken,
      signOut,
      reload: loadSession,
    }),
    [status, user, session, endedReason, signInWithIdToken, signOut, loadSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
