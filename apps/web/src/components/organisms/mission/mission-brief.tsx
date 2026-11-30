import type { MissionDTO, MissionPhaseDTO } from '@mindos/shared';
import { Beacon } from '@/components/atoms/beacon';
import { MicroLabel } from '@/components/atoms/micro-label';
import { RadialGauge } from '@/components/atoms/radial-gauge';
import { StateChip } from '@/components/atoms/state-chip';
import { HudPanel } from '@/components/molecules/hud-panel';

/**
 * The mission statement: one objective, stated once, at the top of the centre
 * column — with a lock badge that says whether the agent is currently held to it.
 *
 * The radar dial is decorative rather than a gauge: it marks this panel as the
 * mission's focal point. It carries no value and is hidden from assistive
 * technology, so nothing is lost by not reading it.
 */
export function MissionBrief({
  mission,
  activePhase,
}: {
  mission: MissionDTO;
  activePhase: MissionPhaseDTO | undefined;
}) {
  const executing = activePhase?.key === 'EXECUTE';
  const live = mission.status === 'RUNNING';

  return (
    <HudPanel
      variant="rail"
      corners={['tl', 'br']}
      className="flex flex-none flex-wrap items-center gap-3"
    >
      <div className="relative flex h-[52px] w-[52px] flex-none items-center justify-center">
        <RadialGauge
          value={0}
          tone="accent"
          size={52}
          rings={['solid', 'inner', 'crosshair']}
          spinSeconds={12}
          className="absolute inset-0"
        />
        <Beacon tone={live ? 'accent' : 'idle'} size={10} />
      </div>

      <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
        <MicroLabel className="tracking-[0.14em] text-hud-label/50">
          NARROW TESTING GOAL · SINGLE OBJECTIVE
        </MicroLabel>
        <h1 className="text-balance text-[22px] font-bold leading-tight tracking-tight text-hud-strong">
          {activePhase?.title ?? mission.title}
        </h1>
      </div>

      <StateChip
        label={
          executing
            ? 'HYPERFOCUS LOCKED'
            : activePhase
              ? `${activePhase.label} IN PROGRESS`
              : mission.status
        }
        tone={executing ? 'ok' : live ? 'accent' : 'idle'}
        pulse={live}
        className="flex-none"
        labelClassName="font-mono text-[10.5px] tracking-[0.1em]"
      />
    </HudPanel>
  );
}
