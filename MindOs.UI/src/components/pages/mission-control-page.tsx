import { Button } from '@/components/atoms/button';
import { ConnectionBanner } from '@/components/molecules/connection-banner';
import { AgentIdPanel } from '@/components/organisms/mission/agent-id-panel';
import { GaugeGrid } from '@/components/organisms/mission/gauge-grid';
import { MissionHeader } from '@/components/organisms/mission/mission-header';
import { ObjectiveTracker } from '@/components/organisms/mission/objective-tracker';
import { PipelineFooter } from '@/components/organisms/mission/pipeline-footer';
import { SignalsPanel } from '@/components/organisms/mission/signals-panel';
import { SolutionPath } from '@/components/organisms/mission/solution-path';
import { TerminalLog } from '@/components/organisms/mission/terminal-log';
import { MissionControlShell } from '@/components/templates/mission-control-shell';
import type { StreamStatus } from '@/features/mission/hooks/use-mission-stream';
import type { MissionObjectiveStatus, MissionSnapshot } from '@/features/mission/types';

/**
 * Mission Control.
 *
 * Presentational: it is handed a snapshot and renders it. Everything about how
 * that snapshot is fetched, streamed and updated lives in the container, which
 * is what lets this page be looked at against a fixture without a server.
 */
export function MissionControlPage({
  snapshot,
  streamStatus,
  onAdvance,
  onToggleObjective,
  onSignOut,
  isAdvancing,
}: {
  snapshot: MissionSnapshot;
  streamStatus: StreamStatus;
  onAdvance: () => void;
  onToggleObjective: (objectiveId: string, next: MissionObjectiveStatus) => void;
  onSignOut: () => void;
  isAdvancing: boolean;
}) {
  const activePhase =
    snapshot.activePhaseIndex >= 0 ? snapshot.phases[snapshot.activePhaseIndex] : undefined;

  const canAdvance = activePhase !== undefined && snapshot.mission.status === 'RUNNING';

  return (
    <MissionControlShell
      accent={snapshot.mission.accent}
      header={
        <MissionHeader
          mission={snapshot.mission}
          uptimeSec={snapshot.uptimeSec}
          isLive={streamStatus === 'live'}
        />
      }
      left={
        <>
          <AgentIdPanel identity={snapshot.identity} />
          <SignalsPanel signals={snapshot.signals} />
        </>
      }
      stage={
        <>
          <ConnectionBanner status={streamStatus} />

          <div className="flex items-center justify-between gap-3">
            <h1 className="truncate text-lg font-semibold text-hud-strong">
              {snapshot.mission.title}
            </h1>

            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={onAdvance}
                disabled={!canAdvance || isAdvancing}
              >
                {isAdvancing ? 'Advancing…' : 'Advance phase'}
              </Button>

              <Button variant="ghost" size="sm" onClick={onSignOut}>
                Sign out
              </Button>
            </div>
          </div>

          <ObjectiveTracker phase={activePhase} onToggleObjective={onToggleObjective} />
          <TerminalLog events={snapshot.events} />
        </>
      }
      right={
        <>
          <GaugeGrid metrics={snapshot.metrics} />
          <SolutionPath path={snapshot.path} />
        </>
      }
      footer={
        <PipelineFooter
          phases={snapshot.phases}
          activePhaseIndex={snapshot.activePhaseIndex}
        />
      }
    />
  );
}
