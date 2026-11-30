import { createContext, useContext } from 'react';
import type { ApiError } from '@/lib/api-error';
import type { AuthProvider, CurrentUser, SessionStatus } from '@/features/auth/types';

/**
 * Where the app is in deciding whether someone is signed in.
 *
 * `initialising` is a distinct state, not a flavour of `anonymous`. On a reload
 * the client has no access token until the first refresh returns, and treating
 * that moment as signed-out would bounce an authenticated user to the login
 * page for a few hundred milliseconds every time they refreshed the page.
 */
export type AuthStatus = 'initialising' | 'authenticated' | 'anonymous';

export interface AuthContextValue {
  readonly status: AuthStatus;
  readonly user: CurrentUser | null;
  readonly session: SessionStatus | null;

  /**
   * Why the last session ended, when it ended on its own.
   *
   * Lets the login page explain an idle timeout rather than presenting a bare
   * form the user did not ask for.
   */
  readonly endedReason: ApiError | null;

  /**
   * Exchanges a provider ID token for a MindOS session.
   *
   * Rejects with the `ApiError` when the API refuses the token, so the sign-in
   * screen can explain it; on success the status becomes `authenticated`.
   */
  signInWithIdToken: (provider: AuthProvider, idToken: string) => Promise<void>;

  /** Ends the session and returns to sign-in. */
  signOut: (everywhere?: boolean) => Promise<void>;

  /** Re-reads the session, after a refresh or a heartbeat. */
  reload: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * The current auth state.
 *
 * Throws rather than returning a default when used outside the provider: a
 * silent `status: 'anonymous'` would render the login page inside an app that
 * was simply wired up wrong, which is far harder to spot than a thrown error.
 */
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);

  if (value === null) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }

  return value;
}
