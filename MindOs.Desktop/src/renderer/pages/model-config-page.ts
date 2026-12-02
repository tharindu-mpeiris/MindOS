/**
 * The AI settings dialog page: connects the model-config store to the form.
 */
import { effect } from '@preact/signals-core';
import { html, render } from 'lit';
import { announce } from '../core/announce';
import { strings } from '../core/strings';
import '../design-system/organisms/mos-model-config-form';
import type { ProviderId } from '../design-system/organisms/mos-model-config-form';
import '../design-system/templates/mos-dialog';
import {
  chooseProvider,
  loadModels,
  loadSettings,
  modelConfig as s,
  save,
  typeKey,
} from '../features/model-config/model-config.store';

/** Mount the AI settings page into `root`. */
export async function mountModelConfigPage(root: HTMLElement): Promise<void> {
  const view = () => html`<mos-dialog .heading=${strings.modelConfig.title} .description=${strings.modelConfig.intro}>
    <mos-model-config-form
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
      @mos-cancel=${() => {
        window.mindos.dialogs.closeSelf();
      }}
    ></mos-model-config-form>
  </mos-dialog>`;

  async function onSave(): Promise<void> {
    if (await save()) {
      announce(strings.modelConfig.saved);
      window.mindos.config.saved();
      window.mindos.dialogs.closeSelf();
    }
  }

  effect(() => {
    render(view(), root);
  });
  await loadSettings();
}
