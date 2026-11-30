'use client';

import { cn } from '@/lib/utils';
import type { ConnectionStatus } from '@/stores/voice-session.store';

interface ConnectionBannerProps {
  status: ConnectionStatus;
  onRetry?: () => void;
  className?: string;
}

const TONE: Record<string, string> = {
  reconnecting: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  failed: 'border-red-400/30 bg-red-400/10 text-red-200',
};

/**
 * Connection state is UI state.
 *
 * A silently dead socket looks exactly like an idle agent — the user speaks,
 * nothing happens, and there is no way to tell whether the agent is thinking
 * or the connection died. In a voice product that is the worst possible
 * failure mode, so transport health is always visible.
 *
 * Presentation only: takes status via props, emits retry via callback.
 */
export function ConnectionBanner({
  status,
  onRetry,
  className,
}: ConnectionBannerProps) {
  if (status === 'idle' || status === 'connected' || status === 'connecting') {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm',
        TONE[status],
        className,
      )}
    >
      <span className="flex items-center gap-2">
        {status === 'reconnecting' && (
          <span className="size-1.5 animate-pulse rounded-full bg-current" />
        )}
        {status === 'reconnecting'
          ? 'Reconnecting…'
          : 'Connection lost. The agent cannot hear you.'}
      </span>

      {status === 'failed' && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-current/30 px-2 py-0.5 text-xs hover:bg-current/10"
        >
          Retry
        </button>
      )}
    </div>
  );
}
