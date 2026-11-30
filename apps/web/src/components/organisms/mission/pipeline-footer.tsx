import type { MissionPhaseDTO } from '@mindos/shared';
import { cn } from '@/lib/utils';
import { DataList } from '@/components/molecules/data-list';
import { HudPanel } from '@/components/molecules/hud-panel';
import { PipelineStep } from '@/components/molecules/pipeline-step';

/**
 * The whole mission at a glance: every phase, in order, with its progress.
 *
 * This is the counterweight to the objective tracker above it. That panel shows
 * one phase in detail because the agent works one at a time; this one keeps the
 * rest of the mission visible so "single objective" never means "no idea what
 * comes next".
 */
export function PipelineFooter({
  phases,
  className,
}: {
  phases: MissionPhaseDTO[];
  className?: string;
}) {
  return (
    <HudPanel
      variant="rail"
      corners={['bl', 'tr']}
      className={cn('z-10 flex flex-none items-center gap-3', className)}
      aria-label="Mission pipeline"
    >
      <DataList
        items={phases}
        keyOf={(phase) => phase.id}
        empty="No pipeline configured"
        renderItem={(phase, index) => (
          <PipelineStep phase={phase} index={index} />
        )}
        className="flex w-full items-center gap-3"
      />
    </HudPanel>
  );
}
