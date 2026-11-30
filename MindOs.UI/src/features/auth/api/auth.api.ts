import { apiRequest } from '@/lib/api-client';
import type {
  AuthenticationResult,
  AuthProvider,
  CurrentUser,
  SignInOptions,
} from '@/features/auth/types';

/**
 * The auth endpoints, in one module.
 *
 * Paths appear here and nowhere else, so a route rename is a single edit rather
 * than a search through components. Each function returns the parsed body and
 * throws an `ApiError` on failure; none of them catches, because what to do
 * about a failure is the caller's decision.
 */
export const authApi = {
  /**
   * Which sign-in providers are configured.
   *
   * Anonymous: it is the first call the login page makes, before any session
   * exists, so it must not trigger the refresh-and-retry path.
   */
  getSignInOptions: (): Promise<SignInOptions> =>
    apiRequest<SignInOptions>('/api/auth/providers', { anonymous: true }),

  /**
   * Opens a session from an ID token the browser obtained from the provider.
   *
   * Anonymous, because no session exists yet. Answers with the same body as
   * refresh and sets the refresh cookie, so the caller adopts the session
   * without a second round trip.
   */
  signInWithIdToken: (provider: AuthProvider, idToken: string): Promise<AuthenticationResult> =>
    apiRequest<AuthenticationResult>(`/api/auth/token/${provider.toLowerCase()}`, {
      method: 'POST',
      body: { idToken },
      anonymous: true,
    }),

  /** The signed-in user. */
  getCurrentUser: (): Promise<CurrentUser> => apiRequest<CurrentUser>('/api/auth/me'),

  /** Ends the current session. */
  signOut: async (everywhere = false): Promise<void> => {
    // `undefined`, not `void`, as the type argument: these endpoints answer 204
    // with no body, and `void` is not valid in a generic position.
    await apiRequest<undefined>(`/api/auth/signout?everywhere=${String(everywhere)}`, {
      method: 'POST',
    });
  },

  /**
   * Tells the API the user is still here, deferring the idle timeout.
   *
   * Cheap by design — the server records it in Redis rather than writing a row,
   * which is what makes calling it on a timer acceptable.
   */
  heartbeat: async (): Promise<void> => {
    await apiRequest<undefined>('/api/auth/heartbeat', { method: 'POST' });
  },
} as const;
