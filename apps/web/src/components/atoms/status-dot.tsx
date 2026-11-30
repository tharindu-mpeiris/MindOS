import type { McpConnectionStatus } from '@mindos/shared';
import { cn } from '@/lib/utils';

export const STATUS_META: Record<
  McpConnectionStatus,
  { label: string; dot: string; text: string; pulse: boolean }
> = {
  CONNECTED: {
    label: 'Connected',
    dot: 'bg-success',
    text: 'text-success',
    pulse: true,
  },
  CONNECTING: {
    label: 'Connecting',
    dot: 'bg-warning',
    text: 'text-warning',
    pulse: true,
  },
  ERROR: {
    label: 'Error',
    dot: 'bg-destructive',
    text: 'text-destructive',
    pulse: false,
  },
  DISABLED: {
    label: 'Disabled',
    dot: 'bg-muted-foreground/50',
    text: 'text-muted-foreground',
    pulse: false,
  },
  UNKNOWN: {
    label: 'Not checked',
    dot: 'bg-muted-foreground/50',
    text: 'text-muted-foreground',
    pulse: false,
  },
};

/**
 * Connection indicator. The label is always rendered as text alongside the dot
 * so status is never conveyed by color alone.
 */
export function StatusDot({
  status,
  showLabel = true,
  className,
}: {
  status: McpConnectionStatus;
  showLabel?: boolean;
  className?: string;
}) {
  const meta = STATUS_META[status];

  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <span className="relative flex h-2 w-2 shrink-0">
        {meta.pulse && (
          <span
            className={cn(
              'absolute inline-flex h-full w-full animate-pulse-ring rounded-full',
              meta.dot,
            )}
          />
        )}
        <span
          className={cn('relative inline-flex h-2 w-2 rounded-full', meta.dot)}
        />
      </span>
      {showLabel && (
        <span className={cn('text-xs font-medium', meta.text)}>
          {meta.label}
        </span>
      )}
    </span>
  );
}
