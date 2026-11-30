import { Skeleton } from '@/components/atoms/skeleton';
import { HudPanel } from '@/components/molecules/hud-panel';
import { MissionControlShell } from '@/components/templates/mission-control-shell';

/**
 * First-paint placeholder.
 *
 * Mirrors the real layout's column widths and panel count rather than showing a
 * centred spinner, so the HUD does not visibly reflow when the snapshot lands.
 * Marked `busy` so a screen reader announces the wait instead of reading out a
 * screenful of empty boxes.
 */
export function MissionControlSkeleton() {
  return (
    <div role="status" aria-busy aria-label="Loading mission telemetry">
      <MissionControlShell
        header={<HudPanel variant="rail" className="h-[58px]" />}
        left={
          <>
            <HudPanel className="h-[190px]" />
            <HudPanel className="h-[130px]" />
            <HudPanel className="min-h-[180px] flex-1" />
          </>
        }
        center={
          <>
            <HudPanel variant="rail" className="h-[78px]" />
            <div className="grid flex-none grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-2.5">
              <HudPanel className="h-[84px]" />
              <HudPanel className="h-[84px]" />
              <HudPanel className="h-[84px]" />
            </div>
            <div className="grid min-h-[250px] flex-1 grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2.5">
              <HudPanel className="min-h-0">
                <Skeleton className="h-full w-full opacity-40" />
              </HudPanel>
              <HudPanel className="min-h-0">
                <Skeleton className="h-full w-full opacity-40" />
              </HudPanel>
            </div>
          </>
        }
        right={
          <>
            <HudPanel className="min-h-[190px] flex-1" />
            <HudPanel className="h-[110px]" />
            <HudPanel className="h-[92px]" />
          </>
        }
        footer={<HudPanel variant="rail" className="h-[46px]" />}
      />
    </div>
  );
}
