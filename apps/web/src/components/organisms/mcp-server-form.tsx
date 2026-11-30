'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  createMcpServerSchema,
  type CreateMcpServerInput,
  type McpServerDTO,
  type McpTransport,
} from '@mindos/shared';
import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Select } from '@/components/atoms/select';
import { Switch } from '@/components/atoms/switch';
import { Textarea } from '@/components/atoms/textarea';
import { Field } from '@/components/molecules/field';
import { HudPanel } from '@/components/molecules/hud-panel';
import {
  KeyValueEditor,
  pairsToRecord,
  recordToPairs,
  type KeyValuePair,
} from '@/components/molecules/key-value-editor';

const TRANSPORTS: { value: McpTransport; label: string; hint: string }[] = [
  {
    value: 'STDIO',
    label: 'stdio — local process',
    hint: 'Spawns a local executable and speaks MCP over stdin/stdout.',
  },
  {
    value: 'HTTP',
    label: 'HTTP — streamable',
    hint: 'JSON-RPC over HTTP. The connection test performs a real handshake.',
  },
  {
    value: 'SSE',
    label: 'SSE — server-sent events',
    hint: 'Long-lived event stream. The test only checks reachability.',
  },
];

interface FormState {
  name: string;
  description: string;
  transport: McpTransport;
  command: string;
  args: string;
  url: string;
  headers: KeyValuePair[];
  env: KeyValuePair[];
  enabled: boolean;
  isDefault: boolean;
}

function toFormState(server?: McpServerDTO | null): FormState {
  return {
    name: server?.name ?? '',
    description: server?.description ?? '',
    transport: server?.transport ?? 'STDIO',
    command: server?.command ?? '',
    args: server?.args.join(' ') ?? '',
    url: server?.url ?? '',
    headers: recordToPairs(server?.headers ?? {}),
    env: recordToPairs(server?.env ?? {}),
    enabled: server?.enabled ?? true,
    isDefault: server?.isDefault ?? false,
  };
}

/**
 * Add/edit form for one MCP server. Validation runs against the *same* zod
 * schema the API uses (`createMcpServerSchema`), so client and server can never
 * disagree about what a valid server config is.
 */
export function McpServerForm({
  server,
  busy,
  onSubmit,
  onCancel,
}: {
  /** null → create mode. */
  server: McpServerDTO | null;
  busy?: boolean;
  onSubmit: (input: CreateMcpServerInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<FormState>(() => toFormState(server));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const isStdio = form.transport === 'STDIO';
  const transportHint = useMemo(
    () => TRANSPORTS.find((t) => t.value === form.transport)?.hint,
    [form.transport],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    const candidate = {
      name: form.name,
      description: form.description || null,
      transport: form.transport,
      // Split on whitespace — quoted args aren't supported, matching how the
      // API passes argv straight through to the child process.
      command: isStdio ? form.command : null,
      args: isStdio ? form.args.split(/\s+/).filter(Boolean) : [],
      url: isStdio ? null : form.url,
      headers: isStdio ? {} : pairsToRecord(form.headers),
      env: isStdio ? pairsToRecord(form.env) : {},
      enabled: form.enabled,
      isDefault: form.isDefault,
    };

    const parsed = createMcpServerSchema.safeParse(candidate);
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
        ),
      );
      return;
    }

    setErrors({});
    await onSubmit(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name}>
          <Input
            value={form.name}
            placeholder="filesystem"
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>

        <Field label="Transport" hint={transportHint}>
          <Select
            value={form.transport}
            onChange={(e) => set('transport', e.target.value as McpTransport)}
          >
            {TRANSPORTS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="Description" error={errors.description}>
        <Textarea
          rows={2}
          value={form.description}
          placeholder="What this server gives the agent access to"
          onChange={(e) => set('description', e.target.value)}
        />
      </Field>

      {isStdio ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Command" required error={errors.command}>
              <Input
                value={form.command}
                placeholder="npx"
                className="font-mono text-xs"
                onChange={(e) => set('command', e.target.value)}
              />
            </Field>
            <Field label="Arguments" hint="Space separated" error={errors.args}>
              <Input
                value={form.args}
                placeholder="-y @modelcontextprotocol/server-filesystem /data"
                className="font-mono text-xs"
                onChange={(e) => set('args', e.target.value)}
              />
            </Field>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium">Environment variables</p>
            <KeyValueEditor
              pairs={form.env}
              onChange={(env) => set('env', env)}
              keyPlaceholder="VAR_NAME"
              valuePlaceholder="value"
              addLabel="Add variable"
              secret
            />
          </div>
        </>
      ) : (
        <>
          <Field label="Endpoint URL" required error={errors.url}>
            <Input
              type="url"
              value={form.url}
              placeholder="https://mcp.example.com/v1"
              className="font-mono text-xs"
              onChange={(e) => set('url', e.target.value)}
            />
          </Field>

          <div className="space-y-2">
            <p className="text-xs font-medium">Headers</p>
            <KeyValueEditor
              pairs={form.headers}
              onChange={(headers) => set('headers', headers)}
              keyPlaceholder="Authorization"
              valuePlaceholder="Bearer …"
              addLabel="Add header"
              secret
            />
          </div>
        </>
      )}

      <HudPanel corners={[]} padded={false} className="space-y-3 p-4">
        <label className="flex items-center justify-between gap-4">
          <span className="space-y-0.5">
            <span className="block text-xs font-medium">Enabled</span>
            <span className="block text-xs text-muted-foreground">
              Disabled servers stay configured but are never connected.
            </span>
          </span>
          <Switch
            label="Enabled"
            checked={form.enabled}
            onCheckedChange={(v) => set('enabled', v)}
          />
        </label>

        <label className="flex items-center justify-between gap-4 border-t border-white/5 pt-3">
          <span className="space-y-0.5">
            <span className="block text-xs font-medium">Default server</span>
            <span className="block text-xs text-muted-foreground">
              Tool calls route here when no server is specified.
            </span>
          </span>
          <Switch
            label="Default server"
            checked={form.isDefault}
            disabled={!form.enabled}
            onCheckedChange={(v) => set('isDefault', v)}
          />
        </label>
      </HudPanel>

      <div className="flex justify-end gap-2 border-t border-white/5 pt-4">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {server ? 'Save changes' : 'Add server'}
        </Button>
      </div>
    </form>
  );
}
