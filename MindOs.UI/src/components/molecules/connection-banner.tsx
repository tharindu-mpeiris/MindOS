import { Spinner } from '@/components/atoms/spinner';
import { StatusDot } from '@/components/atoms/status-dot';
import { MicroLabel } from '@/components/atoms/micro-label';
import { cn } from '@/lib/utils';

/**
 * Reports the realtime connection's state.
 *
 * Renders nothing while the stream is live. A persistent "connected" badge is
 * noise — the HUD moving is the evidence — so this only appears when something
 * is wrong, which is when the user needs to know the numbers may be stale.
 */
export function ConnectionBanner({ status }: { status: 'connecting' | 'live' | 'offline' }) {
  if (status === 'live') {
    return null;
  }

  const isOffline = status === 'offline';

  return (
    <div
      role="status"
      className={cn(
        'flex items-center justify-center gap-2.5 rounded-lg border px-4 py-2',
        isOffline
          ? 'border-state-danger/35 bg-state-danger/10'
          : 'border-state-warn/35 bg-state-warn/10',
      )}
    >
      {isOffline ? (
        <StatusDot tone="danger" />
      ) : (
        <Spinner size={12} className="text-state-warn" />
      )}

      <MicroLabel size="sm" className={isOffline ? 'text-state-danger' : 'text-state-warn'}>
        {isOffline
          ? 'Live updates disconnected — values may be stale'
          : 'Connecting to the mission stream'}
      </MicroLabel>
    </div>
  );
}
