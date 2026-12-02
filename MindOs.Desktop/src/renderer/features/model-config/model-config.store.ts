/**
 * The AI settings dialog's state and actions: load current settings, list models for a key,
 * save. The form never fetches; this store never touches the DOM (architecture §6.5).
 */
import { signal } from '@preact/signals-core';
import { api } from '../../core/api-client';
import type { AsyncStatus } from '../../core/async-state';
import { keyLooksValid, type Provider } from './model-config.validation';

/** A model in the dropdown. */
export interface ModelInfo {
  readonly id: string;
  readonly displayName: string;
}

interface SettingsView {
  readonly provider: Provider;
  readonly model: string;
  readonly hasKey: Readonly<Record<Provider, boolean>>;
}

/** Every piece of the dialog's state. */
export const modelConfig = {
  provider: signal<Provider>('gemini'),
  keySaved: signal<Readonly<Record<Provider, boolean>>>({ gemini: false, anthropic: false }),
  apiKey: signal(''),
  keyError: signal(''),
  models: signal<readonly ModelInfo[]>([]),
  model: signal(''),
  modelsStatus: signal<AsyncStatus>('idle'),
  saveStatus: signal<AsyncStatus>('idle'),
  error: signal(''),
} as const;

/** Load the saved settings when the dialog opens. */
export async function loadSettings(): Promise<void> {
  const result = await api<SettingsView>('GET', '/api/ai/settings');
  if (!result.ok) {
    modelConfig.error.value = result.error.message;
    return;
  }
  modelConfig.provider.value = result.data.provider;
  modelConfig.keySaved.value = result.data.hasKey;
  modelConfig.model.value = result.data.model;
}

/** Switch provider: the old model list no longer applies. */
export function chooseProvider(provider: Provider): void {
  modelConfig.provider.value = provider;
  modelConfig.apiKey.value = '';
  modelConfig.keyError.value = '';
  modelConfig.models.value = [];
  modelConfig.model.value = '';
  modelConfig.modelsStatus.value = 'idle';
  modelConfig.error.value = '';
}

/** The user typed in the key field. */
export function typeKey(key: string, formatMessage: string): void {
  modelConfig.apiKey.value = key;
  modelConfig.keyError.value = keyLooksValid(modelConfig.provider.value, key) ? '' : formatMessage;
}

/** List models for the current provider and (typed or stored) key. */
export async function loadModels(): Promise<void> {
  if (modelConfig.keyError.value) return;
  modelConfig.modelsStatus.value = 'loading';
  modelConfig.error.value = '';
  const key = modelConfig.apiKey.value;
  const result = await api<{ models: ModelInfo[] }>('POST', '/api/ai/models', {
    provider: modelConfig.provider.value,
    ...(key ? { apiKey: key } : {}),
  });
  if (!result.ok) {
    modelConfig.modelsStatus.value = 'error';
    if (result.error.code === 'ai.key_invalid' || result.error.code === 'ai.key_format') {
      modelConfig.keyError.value = result.error.message;
    } else {
      modelConfig.error.value = result.error.message;
    }
    return;
  }
  modelConfig.models.value = result.data.models;
  if (!result.data.models.some((m) => m.id === modelConfig.model.value)) modelConfig.model.value = '';
  modelConfig.modelsStatus.value = 'success';
}

/**
 * Save the choice.
 *
 * @returns Whether it saved.
 */
export async function save(): Promise<boolean> {
  modelConfig.saveStatus.value = 'loading';
  modelConfig.error.value = '';
  const key = modelConfig.apiKey.value;
  const result = await api<null>('PUT', '/api/ai/settings', {
    provider: modelConfig.provider.value,
    model: modelConfig.model.value,
    ...(key ? { apiKey: key } : {}),
  });
  if (!result.ok) {
    modelConfig.saveStatus.value = 'error';
    modelConfig.error.value = result.error.message;
    return false;
  }
  // Don't keep the key in memory longer than needed.
  modelConfig.apiKey.value = '';
  modelConfig.saveStatus.value = 'success';
  return true;
}
