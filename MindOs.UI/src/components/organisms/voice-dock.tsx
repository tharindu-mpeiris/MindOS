import { Kbd } from '@/components/atoms/kbd';
import { MicroLabel } from '@/components/atoms/micro-label';
import { VoiceOrb, type VoiceOrbState } from '@/components/atoms/voice-orb';
import { Notice } from '@/components/molecules/notice';
import { cn } from '@/lib/utils';

/** One spoken line, as the dock renders it. */
export interface VoiceDockLine {
  readonly id: string;
  readonly speaker: 'user' | 'agent';
  readonly text: string;
  readonly final: boolean;
}

const STATE_LABEL: Record<VoiceOrbState, string> = {
  idle: 'Talk to MindOS',
  connecting: 'Connecting…',
  listening: 'Listening',
  hearing: 'Hearing you',
  thinking: 'Thinking…',
  speaking: 'Speaking',
};

/**
 * The floating voice control: one orb to start and end a conversation, the
 * live state beside it, and the last few lines of what was said.
 *
 * Presentational: the container supplies the state and the two callbacks.
 * Marked `data-voice-ui` so the agent's screen reader never lists its own
 * controls — it cannot end or reconfigure itself by accident.
 */
export function VoiceDock({
  state,
  live,
  reconnecting,
  lines,
  activity,
  error,
  onToggle,
  onDismissError,
}: {
  state: VoiceOrbState;
  live: boolean;
  reconnecting: boolean;
  lines: readonly VoiceDockLine[];
  activity: string;
  error: string | undefined;
  onToggle: () => void;
  onDismissError: () => void;
}) {
  const expanded = live || state === 'connecting';
  const label = reconnecting ? 'Reconnecting…' : STATE_LABEL[state];

  return (
    <aside
      data-voice-ui
      aria-label="Voice assistant"
      // Bottom centre: where the eye expects a voice pill, and clear of the
      // corner controls (query devtools, browser extensions) that sit
      // bottom-right.
      className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-2"
    >
      {error !== undefined && (
        <div className="pointer-events-auto w-80 max-w-full animate-slide-up">
          <Notice label="Voice" tone="danger">
            {error}{' '}
            <button type="button" className="underline underline-offset-2" onClick={onDismissError}>
              Dismiss
            </button>
          </Notice>
        </div>
      )}

      {expanded && (
        <section
          className="pointer-events-auto w-80 max-w-full hud-panel glass-edge animate-slide-up px-4 py-3"
          aria-label="Conversation"
        >
          {/* Polite live region: a screen reader hears each finished line
              without being interrupted by every interim word. */}
          <ol aria-live="polite" className="space-y-1.5">
            {lines.length === 0 && (
              <li className="text-[12px] text-hud-text/45">Go ahead — I’m listening.</li>
            )}

            {lines.map((line) => (
              <li
                key={line.id}
                className={cn(
                  'text-[13px] leading-snug transition-opacity',
                  line.speaker === 'user' ? 'text-hud-text/70' : 'text-hud-strong',
                  !line.final && 'opacity-60',
                )}
              >
                <MicroLabel size="sm" className="mr-1.5">
                  {line.speaker === 'user' ? 'You' : 'MindOS'}
                </MicroLabel>
                {line.text}
              </li>
            ))}
          </ol>

          {activity !== '' && (
            <p className="mt-2 truncate border-t border-hud-line/15 pt-2 font-mono text-[10px] text-hud-label/70">
              ↳ {activity}
            </p>
          )}
        </section>
      )}

      <button
        type="button"
        onClick={onToggle}
        disabled={state === 'connecting'}
        aria-pressed={live}
        aria-label={live ? 'End conversation (Ctrl+Space)' : 'Talk to MindOS (Ctrl+Space)'}
        className="pointer-events-auto flex items-center gap-3 rounded-full hud-rail py-1.5 pl-1.5 pr-4 transition-transform focus-visible:outline-none active:scale-[0.98] disabled:opacity-70"
      >
        <VoiceOrb state={state} />

        <span className="flex flex-col items-start" role="status">
          <span className="text-[12px] font-medium text-hud-strong">{label}</span>
          <span className="hidden text-[10px] text-hud-text/45 sm:block">
            {live ? 'Click or ' : 'or press '}
            <Kbd>Ctrl</Kbd>+<Kbd>Space</Kbd>
            {live ? ' to end' : ''}
          </span>
        </span>
      </button>
    </aside>
  );
}
