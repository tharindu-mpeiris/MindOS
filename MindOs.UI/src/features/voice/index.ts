/**
 * The voice feature's public surface.
 *
 * Other features offer operations and describe their state with
 * `useVoiceAction` and `useVoiceContext`; the authenticated shell mounts
 * `VoiceDockContainer` once.
 */
export { VoiceDockContainer } from '@/features/voice/components/voice-dock-container';
export { useVoiceAction, useVoiceContext } from '@/features/voice/hooks/use-voice-action';
export type { VoiceAction, VoiceActionResult } from '@/features/voice/lib/action-registry';
export { matchScore } from '@/features/voice/lib/screen';
