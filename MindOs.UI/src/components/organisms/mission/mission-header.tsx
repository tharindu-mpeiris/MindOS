import { CornerFrame } from '@/components/atoms/corner-frame';
import { MicroLabel } from '@/components/atoms/micro-label';
import { StatusDot } from '@/components/atoms/status-dot';
import { Wordmark } from '@/components/atoms/wordmark';
import { tone as toneClasses } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';
import { MISSION_STATUS_TONE } from '@/features/mission/mission-tone';
import type { Mission } from '@/features/mission/types';

/**
 * The top rail: wordmark, directive, status and uptime.
 *
 * The uptime is formatted from a server-supplied figure rather than computed
 * from the start time against the browser's clock, so a client whose clock is
 * off does not disagree with the mission log beneath it.
 */
export function MissionHeader({
  mission,
  uptimeSec,
  isLive,
}: {
  mission: Mission;
  uptimeSec: number;
  isLive: boolean;
}) {
  const statusTone = MISSION_STATUS_TONE[mission.status];
  const classes = toneClasses(statusTone);

  return (
    <header className="relative hud-rail px-5 py-3.5">
      <CornerFrame corners={['tl', 'tr', 'bl', 'br']} size={16} strong />

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-4">
          <Wordmark size="sm" />

          <span aria-hidden className="h-5 w-px bg-hud-line/25" />

          <div className="min-w-0">
            <MicroLabel as="div" size="sm">
              Directive
            </MicroLabel>
            <p className="mt-1 truncate text-[13px] text-hud-strong">{mission.directive}</p>
          </div>
        </div>

        <div className="flex items-center gap-5">
          {mission.scope !== '' && (
            <div className="hidden min-w-0 lg:block">
              <MicroLabel as="div" size="sm">
                Scope
              </MicroLabel>
              <p className="mt-1 max-w-[18rem] truncate text-[12px] text-hud-text/60">
                {mission.scope}
              </p>
            </div>
          )}

          <div className="text-right">
            <MicroLabel as="div" size="sm">
              Uptime
            </MicroLabel>
            <p className="mt-1 font-mono text-[13px] tabular-nums text-hud-strong">
              {formatUptime(uptimeSec)}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Pulses only while the stream is live, so a dropped connection
                is visible without reading the banner. */}
            <StatusDot tone={statusTone} live={isLive && mission.status === 'RUNNING'} />
            <span className={cn('font-mono text-[10px] tracking-[0.14em]', classes.text)}>
              {mission.status}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}

/** Formats seconds as `H:MM:SS`, or `MM:SS` under an hour. */
function formatUptime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;

  const pad = (value: number) => value.toString().padStart(2, '0');

  return hours > 0
    ? `${String(hours)}:${pad(minutes)}:${pad(remainder)}`
    : `${pad(minutes)}:${pad(remainder)}`;
}
