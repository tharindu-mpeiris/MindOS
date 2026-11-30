'use client';

import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateMcpServerInput,
  McpProbeResultDTO,
  McpServerDTO,
  UpdateMcpServerInput,
} from '@mindos/shared';
import { mcpApi } from '../api/mcp.api';
import { mcpKeys } from '../api/keys';

export interface UseMcpServers {
  servers: McpServerDTO[];
  loading: boolean;
  error: string | null;
  /** Ids with an in-flight mutation — drives per-row busy states. */
  pending: Set<string>;
  refresh: () => Promise<void>;
  create: (input: CreateMcpServerInput) => Promise<McpServerDTO>;
  update: (id: string, input: UpdateMcpServerInput) => Promise<McpServerDTO>;
  remove: (id: string) => Promise<void>;
  setDefault: (id: string) => Promise<void>;
  test: (id: string) => Promise<McpProbeResultDTO>;
  testAll: () => Promise<void>;
}

/**
 * MCP server configuration, backed by TanStack Query.
 *
 * Replaces the hand-rolled `useState` + `fetch` version. The public surface is
 * deliberately identical so `mcp-manager.tsx` and `mcp-server-form.tsx` do not
 * change — this is a data-layer swap, not a UI rewrite.
 *
 * What the rewrite actually buys, none of which the original had:
 *  - request deduplication (two panels mounting no longer double-fetch)
 *  - cache invalidation instead of manual local list surgery
 *  - retry with backoff on transient failures, but never on 4xx
 *  - `pending` derived from real mutation state rather than a hand-managed Set
 */
export function useMcpServers({ enabled }: { enabled: boolean }): UseMcpServers {
  const qc = useQueryClient();

  // Lazy, as before: the workspace only enables this once the MCP panel opens,
  // so the list costs nothing on first paint.
  const query = useQuery({
    queryKey: mcpKeys.servers(),
    queryFn: mcpApi.list,
    enabled,
  });

  const invalidate = useCallback(
    () => qc.invalidateQueries({ queryKey: mcpKeys.servers() }),
    [qc],
  );

  /**
   * Write a server row into the cache.
   *
   * Promoting a default demotes the others server-side (enforced by the
   * `mcp_servers_one_default` partial unique index), so mirror that locally
   * rather than refetching.
   */
  const writeServer = useCallback(
    (server: McpServerDTO) => {
      qc.setQueryData<McpServerDTO[]>(mcpKeys.servers(), (prev = []) => {
        const next = prev.some((s) => s.id === server.id)
          ? prev.map((s) => (s.id === server.id ? server : s))
          : [...prev, server];
        return server.isDefault
          ? next.map((s) => (s.id === server.id ? s : { ...s, isDefault: false }))
          : next;
      });
    },
    [qc],
  );

  const createMutation = useMutation({
    mutationFn: mcpApi.create,
    onSuccess: writeServer,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateMcpServerInput }) =>
      mcpApi.update(id, input),
    onSuccess: writeServer,
  });

  const removeMutation = useMutation({
    mutationFn: mcpApi.remove,
    // Deleting the default promotes another server API-side, so the whole
    // list has to resync — a local filter would leave no default shown.
    onSuccess: invalidate,
  });

  const defaultMutation = useMutation({
    mutationFn: mcpApi.setDefault,
    onSuccess: writeServer,
  });

  const testMutation = useMutation({
    mutationFn: mcpApi.test,
    onSuccess: (result, id) => {
      qc.setQueryData<McpServerDTO[]>(mcpKeys.servers(), (prev = []) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                status: result.status,
                toolCount: result.toolCount,
                lastError: result.lastError,
                lastCheckedAt: result.checkedAt,
              }
            : s,
        ),
      );
    },
  });

  const testAllMutation = useMutation({
    mutationFn: mcpApi.testAll,
    onSuccess: (servers) => qc.setQueryData(mcpKeys.servers(), servers),
  });

  // Derived from real mutation state — the original tracked this by hand and
  // could leak a stuck row if a mutation threw between add and delete.
  //
  // Each mutation's `variables` has a different shape (an id string, or an
  // object carrying one), so each contributes its id explicitly rather than
  // being cast to a common type. The earlier version used a cast that TypeScript
  // correctly rejected as unsound.
  const pending = useMemo(() => {
    const ids = new Set<string>();
    const add = (id: string | undefined): void => {
      if (id) ids.add(id);
    };

    if (updateMutation.isPending) add(updateMutation.variables?.id);
    if (removeMutation.isPending) add(removeMutation.variables);
    if (defaultMutation.isPending) add(defaultMutation.variables);
    if (testMutation.isPending) add(testMutation.variables);

    return ids;
  }, [
    updateMutation.isPending,
    updateMutation.variables,
    removeMutation.isPending,
    removeMutation.variables,
    defaultMutation.isPending,
    defaultMutation.variables,
    testMutation.isPending,
    testMutation.variables,
  ]);

  return {
    servers: query.data ?? [],
    loading: query.isPending || testAllMutation.isPending,
    error: query.error ? (query.error as Error).message : null,
    pending,
    refresh: useCallback(async () => {
      await invalidate();
    }, [invalidate]),
    create: createMutation.mutateAsync,
    update: useCallback(
      (id: string, input: UpdateMcpServerInput) =>
        updateMutation.mutateAsync({ id, input }),
      [updateMutation],
    ),
    remove: useCallback(
      async (id: string) => {
        await removeMutation.mutateAsync(id);
      },
      [removeMutation],
    ),
    setDefault: useCallback(
      async (id: string) => {
        await defaultMutation.mutateAsync(id);
      },
      [defaultMutation],
    ),
    test: testMutation.mutateAsync,
    testAll: useCallback(async () => {
      await testAllMutation.mutateAsync();
    }, [testAllMutation]),
  };
}
