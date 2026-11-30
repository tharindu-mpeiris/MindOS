import type { AgentIdentityDTO, MissionMetricDTO } from '@mindos/shared';
import { BarMeter } from '@/components/atoms/bar-meter';
import { DataList } from '@/components/molecules/data-list';
import { HudPanel } from '@/components/molecules/hud-panel';
import { KeyValueRow } from '@/components/molecules/kv-row';

/**
 * Who is running this mission, and is it healthy.
 *
 * The trace at the bottom is the HEARTBEAT metric — turn latency inverted into
 * a band, so a tall steady trace means the agent is answering quickly. It is
 * real telemetry from `agent_turns`, not an idle animation, which is why an
 * agent that has never run shows a flat line rather than a lively one.
 */
export function AgentIdPanel({
  identity,
  heartbeat,
}: {
  identity: AgentIdentityDTO;
  heartbeat: MissionMetricDTO | undefined;
}) {
  // An agent that has not run yet has no samples. Rendering a baseline of
  // zeroes rather than an empty box keeps the panel's height stable and reads
  // honestly as "flatlined", not as a component that failed to load.
  const history = heartbeat?.history.length
    ? heartbeat.history
    : Array.from({ length: 26 }, () => 0);

  return (
    <HudPanel title={`AGENT · ${identity.callsign}`}>
      <DataList
        items={identity.specs}
        keyOf={(spec) => spec.key}
        renderItem={(spec) => <KeyValueRow label={spec.key} value={spec.value} />}
        className="flex flex-col gap-1.5"
      />

      <BarMeter
        values={history}
        variant="sparkline"
        tone="accent"
        height={34}
        label="Agent response heartbeat over recent turns"
        className="mt-3"
      />
    </HudPanel>
  );
}
