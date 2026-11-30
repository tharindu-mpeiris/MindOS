'use client';

import type { MissionMetricKey, MissionSnapshotDTO } from '@mindos/shared';
import { MissionControlShell } from '@/components/templates/mission-control-shell';
import { CommandBar } from '@/components/molecules/command-bar';
import { AgentIdPanel } from '@/components/organisms/mission/agent-id-panel';
import {
  AgentStatePanel,
  type VoiceAgentProps,
} from '@/components/organisms/mission/agent-state-panel';
import { GaugeGrid } from '@/components/organisms/mission/gauge-grid';
import { HyperfocusPanel } from '@/components/organisms/mission/hyperfocus-panel';
import { MissionBrief } from '@/components/organisms/mission/mission-brief';
import { MissionHeader } from '@/components/organisms/mission/mission-header';
import { ObjectiveTracker } from '@/components/organisms/mission/objective-tracker';
import { PipelineFooter } from '@/components/organisms/mission/pipeline-footer';
import { SignalsPanel } from '@/components/organisms/mission/signals-panel';
import { SolutionPath } from '@/components/organisms/mission/solution-path';
import { TerminalLog } from '@/components/organisms/mission/terminal-log';

/**
 * MINDOS Mission Control.
 *
 * Pure composition: it slices one `MissionSnapshotDTO` across the shell's five
 * slots and does no fetching, no polling, and no derivation beyond picking
 * metrics out of a list. Every number on screen was computed server-side, which
 * is what keeps two open tabs showing the same mission in agreement.
 */
export function MissionControlPage({
  snapshot,
  voice,
  onAsk,
}: {
  snapshot: MissionSnapshotDTO;
  /** Omitted renders the HUD read-only, with no talk affordance. */
  voice?: VoiceAgentProps;
  onAsk?: (text: string) => void;
}) {
  const { mission, phases, activePhaseIndex, metrics, signals, events, path } =
    snapshot;

  const activePhase = phases[activePhaseIndex];
  const metric = (key: MissionMetricKey) => metrics.find((m) => m.key === key);

  const suppression = signals.filter((s) => s.group === 'SUPPRESSION');
  const suppressed = suppression.filter(
    (s) => s.state === 'FILTERED' || s.state === 'BLOCKED',
  );
  const runningObjectives = phases
    .flatMap((phase) => phase.objectives)
    .filter((objective) => objective.status === 'RUNNING').length;

  return (
    <MissionControlShell
      accent={mission.accent}
      header={<MissionHeader snapshot={snapshot} />}
      left={
        <>
          <AgentIdPanel
            identity={snapshot.identity}
            heartbeat={metric('HEARTBEAT')}
          />
          <HyperfocusPanel
            focus={metric('FOCUS_INTENSITY')}
            runningObjectives={runningObjectives}
            suppressedCount={suppressed.length}
            suppressibleCount={suppression.length}
          />
          <SignalsPanel
            signals={signals}
            group="SUPPRESSION"
            className="min-h-[180px] flex-1"
          />
        </>
      }
      center={
        <>
          <MissionBrief mission={mission} activePhase={activePhase} />
          <GaugeGrid metrics={metrics} />
          <div className="grid min-h-[250px] flex-1 grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2.5">
            <ObjectiveTracker phase={activePhase} className="min-h-0" />
            <SolutionPath path={path} className="min-h-0" />
          </div>
        </>
      }
      right={
        <>
          <TerminalLog
            events={events}
            streaming={mission.status === 'RUNNING'}
            className="min-h-[190px] flex-1"
          />
          <SignalsPanel signals={signals} group="EXTERNAL" className="flex-none" />
          <AgentStatePanel
            mission={mission}
            activePhase={activePhase}
            activity={metric('TOOL_THROUGHPUT')}
            voice={voice}
            className="flex-none"
          />
          {onAsk && (
            // The typed counterpart to the robot's microphone — same agent,
            // same turn queue, for when speaking aloud is not an option.
            <CommandBar
              onSubmit={onAsk}
              busy={voice?.state === 'thinking'}
            />
          )}
        </>
      }
      footer={<PipelineFooter phases={phases} />}
    />
  );
}

/**
 * Shown when the account has no mission yet, or when the snapshot could not be
 * loaded at all.
 *
 * Deliberately a real screen rather than a spinner: with no mission there is
 * nothing to wait for, and the useful thing to say is how to start one. When a
 * `message` is present the failure is stated plainly rather than being
 * disguised as an empty state — "no missions" and "the API is down" call for
 * very different next actions.
 */
export function MissionControlEmpty({ message }: { message?: string }) {
  return (
    <MissionControlShell
      header={null}
      left={null}
      center={
        <div className="hud-panel relative flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <h1 className="text-lg font-bold tracking-[0.14em] text-hud-strong">
            {message ? 'TELEMETRY UNAVAILABLE' : 'NO ACTIVE MISSION'}
          </h1>
          <p className="max-w-md text-[12px] leading-relaxed text-hud-dim/50">
            {message ?? (
              <>
                Mission Control renders a live mission — its phase pipeline,
                objectives, gauges and telemetry. Start one by POSTing a title
                and a directive to{' '}
                <code className="font-mono text-hud-label/70">
                  /api/missions
                </code>
                .
              </>
            )}
          </p>
          <p className="max-w-md text-[11px] leading-relaxed text-hud-dim/35">
            Settings are still reachable while no mission is running — say
            &ldquo;Hi MINDOS, open MCP configuration&rdquo;.
          </p>
        </div>
      }
      right={null}
      footer={null}
    />
  );
}
