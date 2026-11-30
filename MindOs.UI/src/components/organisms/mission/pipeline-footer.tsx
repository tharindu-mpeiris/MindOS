import { CornerFrame } from '@/components/atoms/corner-frame';
import { PipelineStep } from '@/components/molecules/pipeline-step';
import { PHASE_STATUS_TONE } from '@/features/mission/mission-tone';
import type { MissionPhase } from '@/features/mission/types';

/**
 * The phase pipeline across the bottom of the HUD.
 *
 * Rendered in the order the server sent, which is pipeline order. The active
 * index comes from the server too rather than being searched for here, because
 * the server is what decides which phase is running.
 */
export function PipelineFooter({
  phases,
  activePhaseIndex,
}: {
  phases: readonly MissionPhase[];
  activePhaseIndex: number;
}) {
  return (
    <footer className="relative hud-rail px-5 py-3.5">
      <CornerFrame corners={['tl', 'tr', 'bl', 'br']} size={16} strong />

      <ol className="flex flex-wrap items-start gap-x-6 gap-y-4 sm:flex-nowrap">
        {phases.map((phase, index) => (
          <PipelineStep
            key={phase.id}
            label={phase.label}
            title={phase.title}
            percent={phase.progressPct}
            tone={PHASE_STATUS_TONE[phase.status]}
            isActive={index === activePhaseIndex}
          />
        ))}
      </ol>
    </footer>
  );
}
