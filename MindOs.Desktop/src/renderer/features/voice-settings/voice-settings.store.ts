/**
 * The Voice tab's state and actions: load the user's voice preferences (and the voices on
 * offer), change them, save. The form never fetches; this store never touches the DOM.
 */
import { signal } from '@preact/signals-core';
import { api } from '../../core/api-client';
import type { AsyncStatus } from '../../core/async-state';

/** Speaking pace, as the backend names it. */
export type SpeechSpeed = 'slow' | 'normal' | 'fast';

/** A voice the server offers. */
export interface VoiceInfo {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
}

interface PreferencesView {
  readonly voice: string;
  readonly speed: SpeechSpeed;
  readonly thinkingSound: boolean;
  readonly voices: VoiceInfo[];
}

/** Every piece of the tab's state. */
export const voiceSettings = {
  voices: signal<readonly VoiceInfo[]>([]),
  voice: signal(''),
  speed: signal<SpeechSpeed>('normal'),
  thinkingSound: signal(true),
  loadStatus: signal<AsyncStatus>('loading'),
  saveStatus: signal<AsyncStatus>('idle'),
  error: signal(''),
} as const;

/** Load the saved preferences and the voice catalog. */
export async function loadVoicePreferences(): Promise<void> {
  voiceSettings.loadStatus.value = 'loading';
  voiceSettings.error.value = '';
  const result = await api<PreferencesView>('GET', '/api/voice/preferences');
  if (!result.ok) {
    voiceSettings.error.value = result.error.message;
    voiceSettings.loadStatus.value = 'error';
    return;
  }
  voiceSettings.voices.value = result.data.voices;
  voiceSettings.voice.value = result.data.voice;
  voiceSettings.speed.value = result.data.speed;
  voiceSettings.thinkingSound.value = result.data.thinkingSound;
  voiceSettings.loadStatus.value = 'success';
}

/**
 * Save the choice.
 *
 * @returns Whether it saved.
 */
export async function saveVoicePreferences(): Promise<boolean> {
  voiceSettings.saveStatus.value = 'loading';
  voiceSettings.error.value = '';
  const result = await api<null>('PUT', '/api/voice/preferences', {
    voice: voiceSettings.voice.value,
    speed: voiceSettings.speed.value,
    thinkingSound: voiceSettings.thinkingSound.value,
  });
  if (!result.ok) {
    voiceSettings.saveStatus.value = 'error';
    voiceSettings.error.value = result.error.message;
    return false;
  }
  voiceSettings.saveStatus.value = 'success';
  return true;
}
