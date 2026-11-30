import { MicroLabel } from '@/components/atoms/micro-label';
import { HudPanel } from '@/components/molecules/hud-panel';
import type { AgentIdentity } from '@/features/mission/types';

/**
 * The identity block on the left rail: callsign, model, mode, focus policy.
 *
 * A definition list, because that is what it is — labelled values, not a table
 * and not a set of paragraphs. Values are mono with tabular figures so a
 * changing percentage does not shift the row beside it.
 */
export function AgentIdPanel({ identity }: { identity: AgentIdentity }) {
  return (
    <HudPanel label="Agent" contentClassName="space-y-4">
      <p className="font-brand text-lg font-bold uppercase tracking-[0.18em] text-accent2">
        {identity.callsign}
      </p>

      <dl className="space-y-2.5">
        {identity.specs.map((spec) => (
          <div key={spec.key} className="flex items-baseline justify-between gap-3">
            <dt>
              <MicroLabel size="sm">{spec.key}</MicroLabel>
            </dt>
            <dd className="truncate font-mono text-[11px] tabular-nums text-hud-text/80">
              {spec.value}
            </dd>
          </div>
        ))}
      </dl>
    </HudPanel>
  );
}
