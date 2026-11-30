'use client';

import { useState } from 'react';
import {
  ArrowLeft,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Server,
  Star,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  CreateMcpServerInput,
  McpServerDTO,
} from '@mindos/shared';
import type { UseMcpServers } from '@/features/mcp';
import { Button } from '@/components/atoms/button';
import { Badge } from '@/components/atoms/badge';
import { IconButton } from '@/components/atoms/icon-button';
import { Skeleton } from '@/components/atoms/skeleton';
import { Spinner } from '@/components/atoms/spinner';
import { StatusDot } from '@/components/atoms/status-dot';
import { Switch } from '@/components/atoms/switch';
import { Tooltip } from '@/components/atoms/tooltip';
import { EmptyState } from '@/components/molecules/empty-state';
import { HudPanel } from '@/components/molecules/hud-panel';
import { Modal } from '@/components/molecules/modal';
import { ConfirmDialog } from '@/components/molecules/confirm-dialog';
import { McpServerForm } from './mcp-server-form';

type View = { mode: 'list' } | { mode: 'form'; server: McpServerDTO | null };

/**
 * MCP server management: add, edit, delete, enable/disable, pick a default, and
 * check connection status. Rendered inside the shared config Modal so it looks
 * identical to every other configuration surface.
 *
 * Presentation only — data arrives via the `mcp` prop, supplied by
 * `McpManagerContainer` in `features/mcp`. Keeping I/O out of organisms is what
 * makes this testable in isolation and reusable outside the config modal.
 */
export function McpManager({
  open,
  onClose,
  mcp,
}: {
  open: boolean;
  onClose: () => void;
  mcp: UseMcpServers;
}) {
  const [view, setView] = useState<View>({ mode: 'list' });
  const [deleting, setDeleting] = useState<McpServerDTO | null>(null);
  const [saving, setSaving] = useState(false);

  const close = () => {
    setView({ mode: 'list' });
    onClose();
  };

  const submit = async (input: CreateMcpServerInput) => {
    if (view.mode !== 'form') return;
    setSaving(true);
    try {
      if (view.server) {
        await mcp.update(view.server.id, input);
        toast.success(`Updated ${input.name}`);
      } else {
        await mcp.create(input);
        toast.success(`Added ${input.name}`);
      }
      setView({ mode: 'list' });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await mcp.remove(deleting.id);
      toast.success(`Removed ${deleting.name}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(null);
    }
  };

  const runTest = async (server: McpServerDTO) => {
    try {
      const result = await mcp.test(server.id);
      if (result.status === 'CONNECTED') {
        toast.success(
          `${server.name} connected${
            result.latencyMs !== null ? ` in ${result.latencyMs}ms` : ''
          }`,
        );
      } else {
        toast.error(`${server.name}: ${result.lastError ?? result.status}`);
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const toggleEnabled = async (server: McpServerDTO, enabled: boolean) => {
    try {
      await mcp.update(server.id, { enabled });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const makeDefault = async (server: McpServerDTO) => {
    try {
      await mcp.setDefault(server.id);
      toast.success(`${server.name} is now the default server`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const isForm = view.mode === 'form';

  return (
    <>
      <Modal
        open={open}
        onClose={close}
        size="lg"
        icon={<Server className="h-4 w-4" />}
        title={
          isForm
            ? view.server
              ? `Edit ${view.server.name}`
              : 'Add MCP server'
            : 'MCP servers'
        }
        description={
          isForm
            ? 'Configure how the agent reaches this Model Context Protocol server.'
            : 'Connect Model Context Protocol servers to extend what the agent can do.'
        }
        footer={
          isForm ? undefined : (
            <>
              <Button
                variant="ghost"
                onClick={() => void mcp.testAll()}
                disabled={mcp.loading || mcp.servers.length === 0}
              >
                <RefreshCw
                  className={mcp.loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
                />
                Test all
              </Button>
              <Button onClick={() => setView({ mode: 'form', server: null })}>
                <Plus className="h-4 w-4" />
                Add server
              </Button>
            </>
          )
        }
      >
        {isForm ? (
          <div className="space-y-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setView({ mode: 'list' })}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to servers
            </Button>
            <McpServerForm
              server={view.server}
              busy={saving}
              onSubmit={submit}
              onCancel={() => setView({ mode: 'list' })}
            />
          </div>
        ) : (
          <div className="space-y-2">
            {mcp.loading && mcp.servers.length === 0 && (
              <div className="space-y-2">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            )}

            {mcp.error && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                {mcp.error}
              </div>
            )}

            {!mcp.loading && !mcp.error && mcp.servers.length === 0 && (
              <EmptyState
                icon={Plug}
                title="No MCP servers yet"
                description="Add a server to give the agent new tools — filesystem access, search, your own APIs."
                action={
                  <Button
                    size="sm"
                    onClick={() => setView({ mode: 'form', server: null })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add your first server
                  </Button>
                }
              />
            )}

            {mcp.servers.map((server) => (
              <McpServerRow
                key={server.id}
                server={server}
                busy={mcp.pending.has(server.id)}
                onEdit={() => setView({ mode: 'form', server })}
                onDelete={() => setDeleting(server)}
                onTest={() => void runTest(server)}
                onToggle={(v) => void toggleEnabled(server, v)}
                onMakeDefault={() => void makeDefault(server)}
              />
            ))}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting?.name ?? 'server'}?`}
        description="The agent will immediately lose access to this server's tools."
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}

function McpServerRow({
  server,
  busy,
  onEdit,
  onDelete,
  onTest,
  onToggle,
  onMakeDefault,
}: {
  server: McpServerDTO;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onTest: () => void;
  onToggle: (enabled: boolean) => void;
  onMakeDefault: () => void;
}) {
  const endpoint =
    server.transport === 'STDIO'
      ? [server.command, ...server.args].filter(Boolean).join(' ')
      : server.url;

  return (
    <HudPanel
      as="article"
      corners={[]}
      padded={false}
      className="p-4 transition-colors hover:border-hud-line/40"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-medium">{server.name}</h3>
            <Badge variant="outline">{server.transport.toLowerCase()}</Badge>
            {server.isDefault && <Badge variant="primary">default</Badge>}
            {server.toolCount > 0 && (
              <Badge>
                {server.toolCount} tool{server.toolCount === 1 ? '' : 's'}
              </Badge>
            )}
          </div>

          {server.description && (
            <p className="mt-1 text-xs text-muted-foreground">
              {server.description}
            </p>
          )}

          {endpoint && (
            <p className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground/70">
              {endpoint}
            </p>
          )}

          <div className="mt-2.5 flex items-center gap-3">
            {busy ? (
              <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Spinner className="h-3 w-3" />
                Working…
              </span>
            ) : (
              <StatusDot status={server.status} />
            )}
            {server.lastError && !busy && (
              <span className="truncate text-xs text-destructive/80">
                {server.lastError}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Tooltip label="Test connection" side="bottom">
            <IconButton
              label={`Test connection to ${server.name}`}
              icon={<Plug />}
              size="sm"
              disabled={busy || !server.enabled}
              onClick={onTest}
            />
          </Tooltip>
          <Tooltip
            label={server.isDefault ? 'Already default' : 'Make default'}
            side="bottom"
          >
            <IconButton
              label={`Make ${server.name} the default server`}
              icon={<Star />}
              size="sm"
              active={server.isDefault}
              disabled={busy || server.isDefault || !server.enabled}
              onClick={onMakeDefault}
            />
          </Tooltip>
          <Tooltip label="Edit" side="bottom">
            <IconButton
              label={`Edit ${server.name}`}
              icon={<Pencil />}
              size="sm"
              disabled={busy}
              onClick={onEdit}
            />
          </Tooltip>
          <Tooltip label="Delete" side="bottom">
            <IconButton
              label={`Delete ${server.name}`}
              icon={<Trash2 />}
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={onDelete}
            />
          </Tooltip>
          <Switch
            label={`${server.enabled ? 'Disable' : 'Enable'} ${server.name}`}
            checked={server.enabled}
            disabled={busy}
            onCheckedChange={onToggle}
            className="ml-1"
          />
        </div>
      </div>
    </HudPanel>
  );
}
