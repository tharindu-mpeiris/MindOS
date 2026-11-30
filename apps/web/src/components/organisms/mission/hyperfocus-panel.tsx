import type { MissionMetricDTO } from '@mindos/shared';
import { BarMeter, segmentValues } from '@/components/atoms/bar-meter';
import { MicroLabel } from '@/components/atoms/micro-label';
import { RadialGauge } from '@/components/atoms/radial-gauge';
import { HudPanel } from '@/components/molecules/hud-panel';

/** Segments in the focus meter. 14 reads as granular without looking noisy. */
const SEGMENT_COUNT = 14;

/**
 * How tightly the agent is held to one objective.
 *
 * The number is projected from two real things: how much competing context is
 * actually suppressed, and how many objectives are running at once. The caption
 * spells out the second factor, because "78%" gives a reader no way to know
 * whether the shortfall came from leaked context or from split attention.
 */
export function HyperfocusPanel({
  focus,
  runningObjectives,
  suppressedCount,
  suppressibleCount,
}: {
  focus: MissionMetricDTO | undefined;
  runningObjectives: number;
  suppressedCount: number;
  suppressibleCount: number;
}) {
  const value = focus?.value ?? 0;

  return (
    <HudPanel title="HYPERFOCUS STATE">
      <div className="flex items-center gap-3">
        <RadialGauge
          value={value}
          tone="accent"
          size={74}
          thickness={0.4}
          rings={['dashed', 'inner']}
          spinSeconds={18}
          label={value.toFixed(0)}
          ariaLabel="Focus intensity"
        />

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <MicroLabel size="sm" className="tracking-[0.1em] text-hud-label/50">
            FOCUS LEVEL
          </MicroLabel>
          <BarMeter
            values={segmentValues(value, SEGMENT_COUNT)}
            variant="segments"
            tone="accent"
            height={16}
          />
          <p className="text-[10.5px] leading-snug text-hud-dim/45">
            {suppressedCount}/{suppressibleCount} context sources filtered ·{' '}
            {runningObjectives === 1
              ? 'single objective locked'
              : runningObjectives === 0
                ? 'no objective running'
                : `attention split across ${runningObjectives} objectives`}
          </p>
        </div>
      </div>
    </HudPanel>
  );
}
