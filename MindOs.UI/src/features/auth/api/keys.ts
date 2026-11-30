/**
 * Query keys for the auth feature.
 *
 * Built from one factory rather than written as literals at each call site. An
 * invalidation only reaches a cache entry whose key it can reproduce exactly,
 * and hand-written arrays drift — the failure is silent, which is the worst
 * kind to debug.
 */
export const authKeys = {
  all: ['auth'] as const,

  /** Which sign-in providers this deployment offers. */
  signInOptions: () => [...authKeys.all, 'sign-in-options'] as const,

  /** The signed-in user. */
  currentUser: () => [...authKeys.all, 'current-user'] as const,
} as const;
