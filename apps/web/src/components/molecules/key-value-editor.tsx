'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/atoms/button';
import { IconButton } from '@/components/atoms/icon-button';
import { Input } from '@/components/atoms/input';

export type KeyValuePair = { key: string; value: string };

/**
 * Editor for the string maps an MCP server needs (HTTP headers, stdio env).
 *
 * Pairs are kept as an ordered array rather than an object so a half-typed key
 * doesn't collide with another row or vanish while the user is still typing;
 * the parent collapses them to an object on submit.
 */
export function KeyValueEditor({
  pairs,
  onChange,
  keyPlaceholder = 'KEY',
  valuePlaceholder = 'value',
  addLabel = 'Add entry',
  secret,
}: {
  pairs: KeyValuePair[];
  onChange: (pairs: KeyValuePair[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
  /** Mask values (used for auth headers). */
  secret?: boolean;
}) {
  const update = (index: number, patch: Partial<KeyValuePair>) =>
    onChange(pairs.map((p, i) => (i === index ? { ...p, ...patch } : p)));

  return (
    <div className="space-y-2">
      {pairs.map((pair, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            aria-label={`${keyPlaceholder} ${i + 1}`}
            value={pair.key}
            placeholder={keyPlaceholder}
            onChange={(e) => update(i, { key: e.target.value })}
            className="h-9 flex-[2] font-mono text-xs"
          />
          <Input
            aria-label={`${valuePlaceholder} ${i + 1}`}
            type={secret ? 'password' : 'text'}
            value={pair.value}
            placeholder={valuePlaceholder}
            onChange={(e) => update(i, { value: e.target.value })}
            className="h-9 flex-[3] font-mono text-xs"
          />
          <IconButton
            label={`Remove entry ${i + 1}`}
            icon={<Trash2 />}
            size="sm"
            variant="danger"
            onClick={() => onChange(pairs.filter((_, idx) => idx !== i))}
          />
        </div>
      ))}

      <Button
        type="button"
        variant="subtle"
        size="sm"
        onClick={() => onChange([...pairs, { key: '', value: '' }])}
      >
        <Plus className="h-3.5 w-3.5" />
        {addLabel}
      </Button>
    </div>
  );
}

/** Collapse editor rows to the wire format, dropping blank keys. */
export function pairsToRecord(pairs: KeyValuePair[]): Record<string, string> {
  return Object.fromEntries(
    pairs
      .map((p) => [p.key.trim(), p.value] as const)
      .filter(([key]) => key.length > 0),
  );
}

export function recordToPairs(record: Record<string, string>): KeyValuePair[] {
  return Object.entries(record).map(([key, value]) => ({ key, value }));
}
