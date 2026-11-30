/**
 * Hierarchical query keys for Mission Control.
 *
 * The socket layer writes deltas straight into the cache under
 * `missionKeys.active()`, so the key has to be reachable from outside the hook
 * that owns the query — inline key arrays would make that impossible.
 */
export const missionKeys = {
  all: ['mission'] as const,
  list: () => [...missionKeys.all, 'list'] as const,
  /** The snapshot the HUD renders — the running mission, else the latest. */
  active: () => [...missionKeys.all, 'active'] as const,
  detail: (id: string) => [...missionKeys.all, 'detail', id] as const,
};
