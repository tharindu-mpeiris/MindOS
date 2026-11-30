/**
 * The auth feature's public surface.
 *
 * Everything outside this feature imports from here, so the internal layout —
 * where a hook lives, which file holds the context — can change without a
 * search-and-replace across the app.
 */
export { AuthProvider } from '@/features/auth/auth-provider';
export { useAuth, type AuthStatus } from '@/features/auth/auth-context';
export { RequireAuth } from '@/features/auth/components/require-auth';
export { SignInContainer } from '@/features/auth/components/sign-in-container';
export { useIdleTimeout } from '@/features/auth/hooks/use-idle-timeout';
export { useSignInOptions } from '@/features/auth/hooks/use-sign-in-options';
export type { AuthProvider as AuthProviderName, CurrentUser, SessionStatus } from '@/features/auth/types';
