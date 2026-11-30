import { MicroLabel } from '@/components/atoms/micro-label';
import { HudPanel } from '@/components/molecules/hud-panel';
import { SignalRow } from '@/components/molecules/signal-row';
import { SIGNAL_STATE_TONE } from '@/features/mission/mission-tone';
import type { MissionSignal } from '@/features/mission/types';

/**
 * The safety posture: what is held or blocked, and what is being suppressed.
 *
 * Two groups in one panel rather than two panels. They share a row shape and a
 * state vocabulary, and splitting them would give the suppression list a header
 * as prominent as the external posture — which it is not.
 */
export function SignalsPanel({ signals }: { signals: readonly MissionSignal[] }) {
  const external = signals.filter((signal) => signal.group === 'EXTERNAL');
  const suppression = signals.filter((signal) => signal.group === 'SUPPRESSION');

  return (
    <HudPanel label="Signals" contentClassName="space-y-5">
      <SignalGroup caption="External" signals={external} />
      <SignalGroup caption="Suppressed" signals={suppression} />
    </HudPanel>
  );
}

function SignalGroup({
  caption,
  signals,
}: {
  caption: string;
  signals: readonly MissionSignal[];
}) {
  if (signals.length === 0) {
    return null;
  }

  return (
    <section className="space-y-1.5">
      <MicroLabel as="h3" size="sm">
        {caption}
      </MicroLabel>

      <ul>
        {signals.map((signal) => (
          <SignalRow
            key={signal.id}
            label={signal.label}
            state={signal.state}
            tone={SIGNAL_STATE_TONE[signal.state]}
          />
        ))}
      </ul>
    </section>
  );
}
