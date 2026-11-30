import type { VoiceOrbState } from '@/components/atoms/voice-orb';
import { VoiceDock } from '@/components/organisms/voice-dock';
import {
  useVoiceSession,
  type VoiceSessionController,
} from '@/features/voice/hooks/use-voice-session';

/**
 * Connects the voice controller to the dock.
 *
 * Renders nothing when the server offers no voice, so an unconfigured
 * deployment shows no button that could only fail.
 */
export function VoiceDockContainer() {
  const voice = useVoiceSession();

  if (voice.phase === 'unavailable') {
    return null;
  }

  const live = voice.phase === 'live';

  return (
    <VoiceDock
      state={orbState(voice)}
      live={live}
      reconnecting={voice.reconnecting}
      lines={voice.transcript}
      activity={voice.activity}
      error={voice.error}
      onToggle={live ? voice.end : voice.start}
      onDismissError={voice.dismissError}
    />
  );
}

/** Folds the session phase, the agent's state and the user's voice into one visual. */
function orbState(voice: VoiceSessionController): VoiceOrbState {
  if (voice.phase === 'connecting') return 'connecting';
  if (voice.phase !== 'live') return 'idle';

  switch (voice.agentState) {
    case 'speaking':
      return 'speaking';
    case 'thinking':
      return 'thinking';
    case 'connecting':
    case 'initializing':
      return 'connecting';
    case 'listening':
      return voice.userSpeaking ? 'hearing' : 'listening';
  }
}
