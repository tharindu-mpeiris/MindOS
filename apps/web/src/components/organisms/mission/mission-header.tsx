'use client';

import type { MissionPhaseDTO, MissionSnapshotDTO } from '@mindos/shared';
import { Beacon } from '@/components/atoms/beacon';
import { MicroLabel } from '@/components/atoms/micro-label';
import { HudPanel } from '@/components/molecules/hud-panel';
import { StatReadout } from '@/components/molecules/stat-readout';
import { useElapsedSeconds } from '@/hooks/use-elapsed';
import { formatUptime } from '@/lib/hud-format';
import { PHASE_STATUS_TONE } from '@/lib/hud-tone';

/**
 * The top rail: is the agent alive, what is it currently told to do, and the
 * three numbers an operator checks first — phase, progress, uptime.
 *
 * The directive truncates rather than wrapping. It is a one-line summary by
 * construction (600 chars max at the API), and a header that changes height
 * when the directive changes would shift the entire dashboard beneath it.
 */
export function MissionHeader({
  snapshot,
}: {
  snapshot: MissionSnapshotDTO;
}) {
  const { mission, phases, activePhaseIndex } = snapshot;
  const activePhase: MissionPhaseDTO | undefined = phases[activePhaseIndex];
  const live = mission.status === 'RUNNING';

  // Ticks locally while the mission runs, and freezes on the snapshot's value
  // once it has ended — a finished mission should report how long it took, not
  // how long ago it finished.
  const runningFor = useElapsedSeconds(live ? mission.startedAt : null);
  const uptimeSec = live ? runningFor : snapshot.uptimeSec;

  return (
    <HudPanel
      variant="rail"
      corners={['tl', 'br']}
      className="z-10 flex flex-none flex-wrap items-center gap-4"
    >
      <div className="flex items-center gap-2.5">
        <Beacon tone={live ? 'accent' : 'idle'} ring={live} size={9} />
        <div className="flex flex-col gap-px">
          <span className="text-[15px] font-bold leading-none tracking-[0.14em] text-hud-strong">
            {live ? 'AI AGENT ACTIVE' : `AGENT ${mission.status}`}
          </span>
          <MicroLabel size="sm" className="tracking-[0.12em] text-hud-label/60">
            MINDOS · {mission.scope || 'SYSTEM STATUS: OPERATIONAL'}
          </MicroLabel>
        </div>
      </div>

      <div
        aria-hidden
        className="hidden h-[30px] w-px bg-gradient-to-b from-transparent via-hud-line/30 to-transparent sm:block"
      />

      {/* A 240px basis rather than plain `flex-1`: without it the directive is
          the block that collapses when the rail wraps, and a one-line summary
          squeezed to two characters is worse than one that takes its own row. */}
      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
        <MicroLabel className="text-hud-label/50">CURRENT DIRECTIVE</MicroLabel>
        <span
          className="truncate text-[13px] font-semibold leading-snug text-hud-strong"
          title={mission.directive}
        >
          {mission.directive}
        </span>
      </div>

      <div className="flex flex-none items-center">
        <StatReadout
          label="PHASE"
          value={activePhase?.label ?? '—'}
          tone={activePhase ? PHASE_STATUS_TONE[activePhase.status] : 'idle'}
        />
        <StatReadout
          label="PROGRESS"
          value={`${activePhase?.progressPct ?? 0}%`}
          tone="ok"
        />
        <StatReadout label="UPTIME" value={formatUptime(uptimeSec)} tone="idle" />
      </div>
    </HudPanel>
  );
}
