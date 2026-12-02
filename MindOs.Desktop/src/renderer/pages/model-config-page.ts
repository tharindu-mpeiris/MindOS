/**
 * The settings dialog page: an "AI model" tab (the model-config store and form) and a "Voice"
 * tab (the voice-settings store and form). Each tab saves on its own.
 */
import { effect, signal } from '@preact/signals-core';
import { html, render } from 'lit';
import { announce } from '../core/announce';
import { strings } from '../core/strings';
import '../design-system/organisms/mos-model-config-form';
import type { ProviderId } from '../design-system/organisms/mos-model-config-form';
import '../design-system/molecules/mos-tabs';
import '../design-system/organisms/mos-voice-settings-form';
import type { SpeechSpeed } from '../design-system/organisms/mos-voice-settings-form';
import '../design-system/templates/mos-dialog';
import {
  chooseProvider,
  loadModels,
  loadSettings,
  modelConfig as s,
  save,
  typeKey,
} from '../features/model-config/model-config.store';
import {
  loadVoicePreferences,
  saveVoicePreferences,
  voiceSettings as v,
} from '../features/voice-settings/voice-settings.store';

type TabId = 'model' | 'voice';

/** Mount the settings page into `root`. */
export async function mountModelConfigPage(root: HTMLElement): Promise<void> {
  const tab = signal<TabId>('model');
  const close = (): void => {
    window.mindos.dialogs.closeSelf();
  };

  const view = () => html`<mos-dialog .heading=${strings.modelConfig.title} .description=${strings.modelConfig.intro}>
    <mos-tabs
      .label=${strings.modelConfig.tabsLabel}
      .tabs=${[
        { id: 'model', label: strings.modelConfig.tabs.model },
        { id: 'voice', label: strings.modelConfig.tabs.voice },
      ]}
      .selected=${tab.value}
      @mos-tab-change=${(event: CustomEvent<{ id: TabId }>) => {
        tab.value = event.detail.id;
      }}
    >
      <mos-model-config-form
        slot="model"
        .labels=${strings.modelConfig}
        .provider=${s.provider.value}
        .keySaved=${s.keySaved.value}
        .apiKey=${s.apiKey.value}
        .keyError=${s.keyError.value}
        .models=${s.models.value}
        .model=${s.model.value}
        .modelsStatus=${s.modelsStatus.value}
        .saveStatus=${s.saveStatus.value}
        .error=${s.error.value}
        @mos-provider-change=${(event: CustomEvent<{ provider: ProviderId }>) => {
          chooseProvider(event.detail.provider);
        }}
        @mos-key-input=${(event: CustomEvent<{ value: string }>) => {
          typeKey(event.detail.value, strings.modelConfig.keyFormat);
        }}
        @mos-load-models=${() => void loadModels()}
        @mos-model-change=${(event: CustomEvent<{ model: string }>) => {
          s.model.value = event.detail.model;
        }}
        @mos-save=${() => void onSave()}
        @mos-cancel=${close}
      ></mos-model-config-form>
      <mos-voice-settings-form
        slot="voice"
        .labels=${strings.voiceSettings}
        .voices=${v.voices.value}
        .voice=${v.voice.value}
        .speed=${v.speed.value}
        .thinkingSound=${v.thinkingSound.value}
        .loadStatus=${v.loadStatus.value}
        .saveStatus=${v.saveStatus.value}
        .error=${v.error.value}
        @mos-voice-change=${(event: CustomEvent<{ voice: string }>) => {
          v.voice.value = event.detail.voice;
        }}
        @mos-speed-change=${(event: CustomEvent<{ speed: SpeechSpeed }>) => {
          v.speed.value = event.detail.speed;
        }}
        @mos-thinking-sound-change=${(event: CustomEvent<{ enabled: boolean }>) => {
          v.thinkingSound.value = event.detail.enabled;
        }}
        @mos-retry=${() => void loadVoicePreferences()}
        @mos-save=${() => void onSaveVoice()}
        @mos-cancel=${close}
      ></mos-voice-settings-form>
    </mos-tabs>
  </mos-dialog>`;

  async function onSave(): Promise<void> {
    if (await save()) {
      announce(strings.modelConfig.saved);
      window.mindos.config.saved();
      close();
    }
  }

  async function onSaveVoice(): Promise<void> {
    if (await saveVoicePreferences()) {
      announce(strings.voiceSettings.saved);
      window.mindos.config.saved();
      close();
    }
  }

  // Escape is the standard "dismiss this dialog" key; it means the same as Cancel.
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });

  effect(() => {
    render(view(), root);
  });
  // Both tabs load up front, so switching tabs never shows a spinner.
  await Promise.all([loadSettings(), loadVoicePreferences()]);
}
