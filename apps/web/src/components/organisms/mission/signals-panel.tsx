import type { MissionSignalDTO, MissionSignalGroup } from '@mindos/shared';
import { cn } from '@/lib/utils';
import { StateChip } from '@/components/atoms/state-chip';
import { DataList } from '@/components/molecules/data-list';
import { HudPanel } from '@/components/molecules/hud-panel';
import { SIGNAL_STATE_TONE } from '@/lib/hud-tone';

/**
 * Signals — both panels.
 *
 * "External Signals" (sandbox isolation, egress, oversight) and "Context
 * Suppression" (the sources being filtered out) were two separately built
 * panels in the source design, differing only in row treatment. They report the
 * same kind of fact, so they share one component and one API table: pass a
 * `group` and the panel renders it.
 *
 * External signals get the tinted row because they are a safety posture worth
 * drawing the eye to; suppression is a longer, quieter inventory and gets the
 * hairline list.
 */
const GROUP_META: Record<
  MissionSignalGroup,
  { title: string; variant: 'solid' | 'bare'; empty: string }
> = {
  EXTERNAL: {
    title: 'EXTERNAL SIGNALS',
    variant: 'solid',
    empty: 'No external signals reported',
  },
  SUPPRESSION: {
    title: 'CONTEXT SUPPRESSION',
    variant: 'bare',
    empty: 'Nothing suppressed',
  },
};

export function SignalsPanel({
  signals,
  group,
  className,
}: {
  signals: MissionSignalDTO[];
  group: MissionSignalGroup;
  className?: string;
}) {
  const meta = GROUP_META[group];
  const rows = signals.filter((signal) => signal.group === group);

  return (
    <HudPanel
      title={meta.title}
      corners={group === 'EXTERNAL' ? ['tl'] : ['tl', 'br']}
      className={cn('flex flex-col', className)}
    >
      <DataList
        items={rows}
        keyOf={(signal) => signal.id}
        empty={meta.empty}
        renderItem={(signal) => (
          <StateChip
            label={signal.label}
            state={signal.state}
            tone={SIGNAL_STATE_TONE[signal.state]}
            variant={meta.variant}
          />
        )}
        className={cn(
          'flex min-h-0 flex-1 flex-col',
          meta.variant === 'solid' ? 'gap-1.5' : 'gap-0',
        )}
      />
    </HudPanel>
  );
}
