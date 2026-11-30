import { cn } from '@/lib/utils';
import { MicroLabel } from '@/components/atoms/micro-label';
import { RadialGauge } from '@/components/atoms/radial-gauge';
import { HudPanel } from '@/components/molecules/hud-panel';
import type { Tone } from '@/lib/hud-tone';

/**
 * One gauge in the mission's instrument row: a dial, its name, and a one-line
 * note explaining what the number means.
 *
 * The note is not decoration. "84%" on its own is unreadable — the caption is
 * what tells a reader whether that is good, and it comes from `METRIC_META` in
 * the shared contracts so the API and the HUD describe the metric identically.
 */
export function GaugeCard({
  label,
  note,
  value,
  display,
  tone = 'accent',
  className,
}: {
  label: string;
  note: string;
  /** 0–100, drives the arc. */
  value: number;
  /** Formatted centre text — may carry a unit the arc cannot show. */
  display: string;
  tone?: Tone;
  className?: string;
}) {
  return (
    <HudPanel
      corners={['tl']}
      cornerTone={tone}
      className={cn('flex items-center gap-3', className)}
    >
      <RadialGauge
        value={value}
        tone={tone}
        size={56}
        label={display}
        ariaLabel={`${label}: ${display}`}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <MicroLabel className="tracking-[0.12em] text-hud-label/50">
          {label}
        </MicroLabel>
        <span className="text-[11px] leading-snug text-hud-dim/45">{note}</span>
      </div>
    </HudPanel>
  );
}
