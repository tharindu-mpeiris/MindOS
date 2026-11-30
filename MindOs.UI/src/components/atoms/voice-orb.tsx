import { tone as toneClasses, type Tone } from '@/lib/hud-tone';
import { cn } from '@/lib/utils';

/** What the orb shows; one visual per moment of a conversation. */
export type VoiceOrbState =
  'idle' | 'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking';

const ORB_TONE: Record<VoiceOrbState, Tone> = {
  idle: 'accent',
  connecting: 'idle',
  listening: 'accent',
  hearing: 'ok',
  thinking: 'info',
  speaking: 'ok',
};

/**
 * The animated emitter at the centre of the voice dock.
 *
 * Motion carries the turn-taking cues a face would: a slow breath while
 * listening, a quickening ring while the user speaks, a spin while thinking,
 * and an outward pulse while MindOS talks. Decorative — the dock writes the
 * state out beside it for assistive technology.
 */
export function VoiceOrb({ state, size = 44 }: { state: VoiceOrbState; size?: number }) {
  const classes = toneClasses(ORB_TONE[state]);
  const busy = state === 'connecting' || state === 'thinking';
  const active = state === 'hearing' || state === 'speaking';

  return (
    <span
      aria-hidden
      className="relative inline-grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      {/* Outer ring: spins while waiting on the network or the model. */}
      <span
        className={cn(
          'absolute inset-0 rounded-full border-2 border-dashed transition-colors duration-300',
          classes.border,
          busy ? 'animate-hud-spin [--hud-spin-speed:2.4s]' : 'opacity-40',
        )}
      />

      {/* Ripple: radiates while someone is talking. */}
      {active && (
        <span className={cn('absolute inset-0 rounded-full animate-hud-ring', classes.softBg)} />
      )}

      {/* Core: breathes while listening. */}
      <span
        className={cn(
          'relative rounded-full transition-all duration-300',
          classes.bg,
          classes.glow,
          state === 'listening' && 'animate-hud-pulse',
          state === 'idle' && 'opacity-70',
        )}
        style={{ width: size * (active ? 0.46 : 0.36), height: size * (active ? 0.46 : 0.36) }}
      />
    </span>
  );
}
