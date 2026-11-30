'use client';

import { Mic, MicOff } from 'lucide-react';
import type {
  AgentState,
  MissionDTO,
  MissionMetricDTO,
  MissionPhaseDTO,
  MissionPhaseKey,
} from '@mindos/shared';
import type { MicPermission } from '@/hooks/use-voice-agent';
import { cn } from '@/lib/utils';
import { BarMeter } from '@/components/atoms/bar-meter';
import { MicroLabel } from '@/components/atoms/micro-label';
import { AgentAvatar } from '@/components/molecules/agent-avatar';
import { HudPanel } from '@/components/molecules/hud-panel';
import { tone as toneClasses, type Tone } from '@/lib/hud-tone';

/**
 * What the agent is doing, in a word.
 *
 * The verb comes from the phase — this is the one place in the HUD that
 * translates a pipeline stage into plain language, so a reader who does not
 * know what "RECON" means still learns that the agent is observing.
 */
const PHASE_VERB: Record<MissionPhaseKey, string> = {
  RECON: 'Observing',
  SCAN: 'Enumerating',
  ANALYZE: 'Reasoning',
  EXECUTE: 'Executing',
  REPORT: 'Reporting',
};

/**
 * Conversation state outranks mission state on this panel. When the user is
 * talking to the agent, "Listening…" is the honest answer to "what is it
 * doing", even mid-phase.
 */
const VOICE_STATE: Record<
  Exclude<AgentState, 'idle'>,
  { label: string; tone: Tone }
> = {
  listening: { label: 'Listening…', tone: 'info' },
  thinking: { label: 'Thinking…', tone: 'accent' },
  speaking: { label: 'Speaking…', tone: 'ok' },
};

/** Bars in the voice trace. */
const BAR_COUNT = 12;

/** The wake phrase, shown as the hint. Must match `lib/wake-phrase.ts`. */
const WAKE_HINT = 'Say "Hi MINDOS"';

export interface VoiceAgentProps {
  state: AgentState;
  /** Ambient recognition is running — the mic is open. */
  listening: boolean;
  /** Addressed by name and waiting for a command. */
  awake: boolean;
  supported: boolean;
  connected: boolean;
  micPermission: MicPermission;
  /** 0–1 mic amplitude. */
  level: number;
  transcript: string;
  reply: string;
  error: string | null;
  onEnableVoice: () => void | Promise<void>;
}

/**
 * The agent: its state, its latest utterance, and how to reach it.
 *
 * Deliberately **not** a button. The agent listens ambiently and wakes on its
 * name, so a press-to-talk control would contradict how it actually works —
 * the robot reports, it does not gate. The only interactive element is the
 * one-time "Enable voice" chip, and it appears solely while the microphone
 * permission has not been granted, because no browser will open a mic without
 * a gesture.
 *
 * Voice is optional: `voice` may be omitted, and the panel then reports mission
 * state only.
 */
export function AgentStatePanel({
  mission,
  activePhase,
  activity,
  voice,
  className,
}: {
  mission: MissionDTO;
  activePhase: MissionPhaseDTO | undefined;
  /** Tool throughput history — the trace when the agent is not speaking. */
  activity: MissionMetricDTO | undefined;
  voice?: VoiceAgentProps;
  className?: string;
}) {
  const live = mission.status === 'RUNNING' && activePhase !== undefined;
  const talking = voice !== undefined && voice.state !== 'idle';

  const missionTone: Tone =
    activePhase?.key === 'EXECUTE' ? 'ok' : live ? 'accent' : 'idle';
  const tone =
    talking && voice.state !== 'idle'
      ? VOICE_STATE[voice.state].tone
      : voice?.awake
        ? VOICE_STATE.listening.tone
        : missionTone;

  // "Awake" outranks the phase but not an in-flight turn: having just been
  // addressed is the most specific thing true about the agent right now.
  const state =
    talking && voice.state !== 'idle'
      ? VOICE_STATE[voice.state].label
      : voice?.awake
        ? 'Listening…'
        : live
          ? `${PHASE_VERB[activePhase.key]}…`
          : titleCase(mission.status);

  // What the agent last heard or said outranks the phase title: it is the more
  // recent and more specific fact. Falls back so the line is never empty.
  const detail =
    voice?.reply ||
    voice?.transcript ||
    activePhase?.title ||
    mission.title;

  // Live mic amplitude while listening, tool activity otherwise. Both are real
  // measurements — the trace never animates on invented data.
  const levels =
    voice?.listening && voice.level > 0
      ? micEnvelope(voice.level)
      : (activity?.history ?? []).slice(-BAR_COUNT);

  return (
    <HudPanel
      corners={['br']}
      cornerTone={tone}
      className={className}
      padded={false}
    >
      <div className="relative flex items-center gap-3 overflow-hidden px-3 py-2.5">
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute -bottom-8 left-1/2 h-16 w-40 -translate-x-1/2 rounded-[50%] blur-xl',
            toneClasses(tone).softBg,
          )}
        />

        {/* Reports, never gates. The badge is a live mic indicator, not a
            control — the agent is reached by saying its name. */}
        <div className="relative flex-none">
          <AgentAvatar tone={tone} />
          {voice && (
            <span
              aria-hidden
              className={cn(
                'absolute -bottom-0.5 left-1/2 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full border transition-colors',
                voice.listening
                  ? cn(
                      toneClasses(voice.awake ? 'info' : 'ok').bg,
                      'border-transparent text-hud-void',
                    )
                  : 'border-hud-line/40 bg-hud-void/80 text-hud-label/70',
              )}
            >
              {voice.supported && voice.micPermission !== 'denied' ? (
                <Mic className="h-3 w-3" />
              ) : (
                <MicOff className="h-3 w-3" />
              )}
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <MicroLabel size="sm" className="tracking-[0.14em] text-hud-label/50">
            AGENT STATE
          </MicroLabel>
          <span
            className={cn(
              'text-[13px] font-bold leading-snug',
              toneClasses(tone).text,
            )}
          >
            {state}
          </span>
          <p
            // The reply streams in token by token, so it is announced politely
            // rather than read out on every fragment.
            aria-live="polite"
            className="line-clamp-2 text-balance text-[10.5px] leading-snug text-hud-dim/50"
          >
            {detail}
          </p>

          {voice?.error && (
            <p role="alert" className="text-[10px] text-state-danger">
              {voice.error}
            </p>
          )}

          {voice && !voice.supported ? (
            <p className="text-[10px] text-hud-dim/40">
              Speech input needs Chrome or Edge — type below instead.
            </p>
          ) : voice && voice.micPermission !== 'granted' ? (
            // The single unavoidable click. A browser will not open a
            // microphone without a gesture; once granted the permission sticks
            // to the origin and listening resumes on its own every visit after.
            <button
              type="button"
              onClick={() => void voice.onEnableVoice()}
              disabled={voice.micPermission === 'denied'}
              className="mt-0.5 flex w-fit items-center gap-1.5 rounded-md border border-hud-line/40 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-hud-label/70 transition-colors hover:border-accent2/50 hover:text-accent2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Mic aria-hidden className="h-2.5 w-2.5" />
              {voice.micPermission === 'denied'
                ? 'Microphone blocked'
                : 'Enable voice'}
            </button>
          ) : voice?.listening && !voice.awake ? (
            <p className="text-[10px] text-hud-dim/40">
              {WAKE_HINT} — otherwise the agent stays inactive.
            </p>
          ) : null}

          <BarMeter
            values={levels}
            variant="levels"
            tone={tone}
            height={14}
            label={
              voice?.listening
                ? 'Microphone input level'
                : 'Recent tool activity'
            }
            className="mt-0.5"
          />
        </div>
      </div>
    </HudPanel>
  );
}

/**
 * A symmetric envelope scaled by real mic amplitude.
 *
 * Deliberately deterministic. Randomising each bar per frame reads as livelier,
 * but it would mean the trace moved when the microphone heard nothing — this
 * panel is telemetry, and a meter that twitches on silence is lying.
 */
function micEnvelope(level: number): number[] {
  const amplitude = Math.min(1, Math.max(0, level));
  return Array.from({ length: BAR_COUNT }, (_, i) => {
    // Peak at the centre, tapering to the edges.
    const distance = Math.abs(i - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
    const shape = 1 - distance ** 2;
    // A floor keeps the trace visible while the mic is live but quiet.
    return Math.round(12 + amplitude * shape * 88);
  });
}

function titleCase(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase();
}
