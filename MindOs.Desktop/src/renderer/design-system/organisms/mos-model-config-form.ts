/**
 * `<mos-model-config-form>`: provider → key → load models → model → save, with every state.
 */
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emit } from '../foundations/events';
import { baseStyles, MosElement } from '../foundations/mos-element';
import '../atoms/mos-badge';
import '../atoms/mos-button';
import '../atoms/mos-spinner';
import '../molecules/mos-secret-field';
import '../molecules/mos-select-field';

/** A provider the form offers. */
export type ProviderId = 'gemini' | 'anthropic';

/** One model in the dropdown. */
export interface ModelChoice {
  readonly id: string;
  readonly displayName: string;
}

/** Where an async step is. */
export type StepStatus = 'idle' | 'loading' | 'success' | 'error';

/** The text the form shows (the page passes `strings.modelConfig`). */
export interface ModelConfigLabels {
  readonly provider: string;
  readonly providers: Readonly<Record<ProviderId, string>>;
  readonly apiKey: string;
  readonly keyHint: Readonly<Record<ProviderId, string>>;
  readonly loadModels: string;
  readonly loading: string;
  readonly model: string;
  readonly chooseModel: string;
  readonly noModels: string;
  readonly save: string;
  readonly cancel: string;
  readonly retry: string;
}

/**
 * The AI settings form. Purely presentational: the page owns the data and the calls.
 *
 * Progressive disclosure: the model dropdown appears only once models have loaded, and Save is
 * enabled only with a model chosen.
 *
 * @fires mos-provider-change - `{ provider }`.
 * @fires mos-key-input - `{ value }`.
 * @fires mos-load-models - Load models for the current provider and key.
 * @fires mos-model-change - `{ model }`.
 * @fires mos-save - Save the choice.
 * @fires mos-cancel - Close without saving.
 */
@customElement('mos-model-config-form')
export class MosModelConfigForm extends MosElement {
  @property() provider: ProviderId = 'gemini';
  @property({ attribute: false }) keySaved: Readonly<Record<ProviderId, boolean>> = {
    gemini: false,
    anthropic: false,
  };
  @property({ attribute: false }) apiKey = '';
  @property() keyError = '';
  @property({ attribute: false }) models: readonly ModelChoice[] = [];
  @property() model = '';
  @property() modelsStatus: StepStatus = 'idle';
  @property() saveStatus: StepStatus = 'idle';
  @property() error = '';
  @property({ attribute: false }) labels!: ModelConfigLabels;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      form {
        display: grid;
        gap: var(--mos-space-5);
      }
      fieldset {
        border: 0;
        padding: 0;
        margin: 0;
        display: grid;
        gap: var(--mos-space-2);
      }
      legend {
        font-weight: 600;
        margin-bottom: var(--mos-space-2);
      }
      .option {
        display: flex;
        align-items: center;
        gap: var(--mos-space-3);
        min-height: 44px;
        padding: 0 var(--mos-space-3);
        border-radius: var(--mos-radius-md);
        border: 1px solid var(--mos-border);
        background: var(--mos-surface-2);
        cursor: pointer;
      }
      .option:has(input:checked) {
        border-color: var(--mos-color-accent-strong);
        box-shadow: inset 0 0 0 1px var(--mos-color-accent-strong);
      }
      .option span {
        flex: 1;
      }
      .load {
        display: flex;
        align-items: center;
        gap: var(--mos-space-3);
      }
      .status {
        color: var(--mos-text-muted);
      }
      .banner {
        padding: var(--mos-space-3);
        border-radius: var(--mos-radius-md);
        border: 1px solid var(--mos-color-danger);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--mos-space-3);
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--mos-space-2);
      }
    `,
  ];

  override render() {
    const l = this.labels;
    const loaded = this.modelsStatus === 'success';
    return html`<form
      novalidate
      @submit=${(event: Event) => {
        event.preventDefault();
        if (this.model) emit(this, 'mos-save');
      }}
    >
      <fieldset>
        <legend>${l.provider}</legend>
        ${(['gemini', 'anthropic'] as const).map(
          (id) => html`<label class="option">
            <input
              type="radio"
              name="provider"
              value=${id}
              .checked=${this.provider === id}
              @change=${() => {
                emit(this, 'mos-provider-change', { provider: id });
              }}
            />
            <span>${l.providers[id]}</span>
            ${this.keySaved[id] ? html`<mos-badge tone="success">Key saved</mos-badge>` : nothing}
          </label>`,
        )}
      </fieldset>

      <mos-secret-field
        .label=${l.apiKey}
        .value=${this.apiKey}
        .saved=${this.keySaved[this.provider]}
        .hint=${l.keyHint[this.provider]}
        .error=${this.keyError}
        @mos-input=${(event: CustomEvent<{ value: string }>) => {
          emit(this, 'mos-key-input', { value: event.detail.value });
        }}
      ></mos-secret-field>

      <div class="load">
        <mos-button
          .busy=${this.modelsStatus === 'loading'}
          @click=${() => {
            emit(this, 'mos-load-models');
          }}
          >${l.loadModels}</mos-button
        >
        ${this.modelsStatus === 'loading' ? html`<span class="status" role="status">${l.loading}</span>` : nothing}
      </div>

      ${loaded && this.models.length === 0 ? html`<p class="status" role="status">${l.noModels}</p>` : nothing}
      ${loaded && this.models.length
        ? html`<mos-select-field
            .label=${l.model}
            .placeholder=${l.chooseModel}
            .options=${this.models.map((m) => ({ value: m.id, label: m.displayName }))}
            .value=${this.model}
            @mos-change=${(event: CustomEvent<{ value: string }>) => {
              emit(this, 'mos-model-change', { model: event.detail.value });
            }}
          ></mos-select-field>`
        : nothing}

      ${this.error
        ? html`<div class="banner" role="alert">
            <span>${this.error}</span>
            <mos-button variant="quiet" @click=${() => { emit(this, 'mos-load-models'); }}>${l.retry}</mos-button>
          </div>`
        : nothing}

      <div class="actions">
        <mos-button variant="quiet" @click=${() => { emit(this, 'mos-cancel'); }}>${l.cancel}</mos-button>
        <mos-button
          variant="primary"
          type="submit"
          .disabled=${!this.model}
          .busy=${this.saveStatus === 'loading'}
          >${l.save}</mos-button
        >
      </div>
    </form>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-model-config-form': MosModelConfigForm;
  }
}
