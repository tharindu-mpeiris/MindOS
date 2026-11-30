import { MicroLabel } from '@/components/atoms/micro-label';
import { ProgressTrack } from '@/components/atoms/progress-track';
import { HudPanel } from '@/components/molecules/hud-panel';
import { ObjectiveRow } from '@/components/molecules/objective-row';
import { OBJECTIVE_STATUS_TONE, PHASE_STATUS_TONE } from '@/features/mission/mission-tone';
import type { MissionObjectiveStatus, MissionPhase } from '@/features/mission/types';

/**
 * The objectives of the phase currently running.
 *
 * One phase, not all five. Single-objective focus is the product's premise, and
 * a tracker listing twenty-five objectives would contradict the thing the HUD
 * exists to show.
 */
export function ObjectiveTracker({
  phase,
  onToggleObjective,
}: {
  phase: MissionPhase | undefined;
  onToggleObjective?: (objectiveId: string, next: MissionObjectiveStatus) => void;
}) {
  if (phase === undefined) {
    return (
      <HudPanel label="Objectives">
        <p className="text-[12px] text-hud-text/45">
          No phase is running. Advance the pipeline to begin one.
        </p>
      </HudPanel>
    );
  }

  const done = phase.objectives.filter((objective) => objective.status === 'DONE').length;
  const total = phase.objectives.length;

  return (
    <HudPanel label="Objectives" contentClassName="space-y-3">
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate text-[12px] text-hud-strong">{phase.title}</p>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-hud-text/50">
            {done}/{total}
          </span>
        </div>

        <ProgressTrack
          percent={total === 0 ? 0 : (done / total) * 100}
          tone={PHASE_STATUS_TONE[phase.status]}
        />
      </div>

      <ul className="-mx-2 space-y-0.5">
        {phase.objectives.map((objective) => (
          <ObjectiveRow
            key={objective.id}
            label={objective.label}
            status={objective.status}
            tone={OBJECTIVE_STATUS_TONE[objective.status]}
            isDone={objective.status === 'DONE'}
            onToggle={
              onToggleObjective === undefined
                ? undefined
                : () => {
                    // Toggles between done and queued, which is the only
                    // transition a person drives by hand; the agent drives the
                    // rest.
                    onToggleObjective(
                      objective.id,
                      objective.status === 'DONE' ? 'QUEUED' : 'DONE',
                    );
                  }
            }
          />
        ))}
      </ul>

      {total === 0 && <MicroLabel>No objectives in this phase</MicroLabel>}
    </HudPanel>
  );
}
