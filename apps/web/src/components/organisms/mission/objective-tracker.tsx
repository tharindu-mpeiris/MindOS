import type { MissionPhaseDTO } from '@mindos/shared';
import { cn } from '@/lib/utils';
import { MetricValue } from '@/components/atoms/metric-value';
import { DataList } from '@/components/molecules/data-list';
import { HudPanel } from '@/components/molecules/hud-panel';
import { ObjectiveRow } from '@/components/molecules/objective-row';

/**
 * The objectives of the phase currently running.
 *
 * Scoped to one phase on purpose: the whole premise of this HUD is that the
 * agent works one narrow objective at a time, so showing all twenty-five at
 * once would contradict what the panel is for. The pipeline footer is where the
 * rest of the mission lives.
 */
export function ObjectiveTracker({
  phase,
  className,
}: {
  phase: MissionPhaseDTO | undefined;
  className?: string;
}) {
  const objectives = phase?.objectives ?? [];
  const done = objectives.filter((o) => o.status === 'DONE').length;

  return (
    <HudPanel
      title="OBJECTIVE TRACKING"
      trailing={
        <MetricValue size="sm" tone="accent">
          {done} / {objectives.length} COMPLETE
        </MetricValue>
      }
      className={cn('flex flex-col', className)}
    >
      <DataList
        items={objectives}
        keyOf={(objective) => objective.id}
        empty={phase ? 'No objectives in this phase' : 'No active phase'}
        renderItem={(objective) => (
          <ObjectiveRow label={objective.label} status={objective.status} />
        )}
        className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto scrollbar-thin"
      />
    </HudPanel>
  );
}
