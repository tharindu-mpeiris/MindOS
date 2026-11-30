/**
 * Query keys for the mission feature.
 *
 * Built from one factory. An invalidation only reaches a cache entry whose key
 * it can reproduce exactly, and hand-written arrays drift silently.
 */
export const missionKeys = {
  all: ['mission'] as const,

  /** The user's live mission. */
  active: () => [...missionKeys.all, 'active'] as const,

  /** One mission's snapshot. */
  detail: (missionId: string) => [...missionKeys.all, 'detail', missionId] as const,

  /** The mission list. */
  list: () => [...missionKeys.all, 'list'] as const,
} as const;
