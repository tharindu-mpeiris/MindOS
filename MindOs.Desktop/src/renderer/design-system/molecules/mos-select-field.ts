/**
 * `<mos-select-field>`: a labelled dropdown with hint and error text.
 */
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emit } from '../foundations/events';
import { baseStyles, MosElement } from '../foundations/mos-element';

/** One option. */
export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

/**
 * A select with its label, hint and error tied together for assistive technology.
 *
 * @property label - Visible label.
 * @property options - The choices.
 * @property value - The selected value ('' for none).
 * @property placeholder - Shown as the first, empty choice.
 * @property hint - Help text under the field.
 * @property error - Error text; marks the field invalid.
 * @property disabled - Disables the field.
 * @fires mos-change - `{ value }` when the selection changes.
 */
@customElement('mos-select-field')
export class MosSelectField extends MosElement {
  @property() label = '';
  @property({ attribute: false }) options: readonly SelectOption[] = [];
  @property() value = '';
  @property() placeholder = '';
  @property() hint = '';
  @property() error = '';
  @property({ type: Boolean }) disabled = false;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        gap: var(--mos-space-1);
      }
      label {
        font-weight: 600;
      }
      select {
        min-height: var(--mos-target-min);
        border-radius: var(--mos-radius-md);
        border: 1px solid var(--mos-border);
        background: var(--mos-surface-2);
        color: var(--mos-text);
        font: inherit;
        padding: 0 var(--mos-space-2);
      }
      select[aria-invalid='true'] {
        border-color: var(--mos-color-danger);
      }
      .hint {
        color: var(--mos-text-muted);
        font-size: var(--mos-font-size-sm);
      }
      .error {
        color: var(--mos-text-danger);
        font-size: var(--mos-font-size-sm);
      }
    `,
  ];

  override render() {
    const described = [this.hint ? 'hint' : '', this.error ? 'error' : ''].filter(Boolean).join(' ');
    return html`
      <label for="control">${this.label}</label>
      <select
        id="control"
        .value=${this.value}
        ?disabled=${this.disabled}
        aria-invalid=${this.error ? 'true' : 'false'}
        aria-describedby=${described || nothing}
        @change=${(event: Event) => {
          emit(this, 'mos-change', { value: (event.target as HTMLSelectElement).value });
        }}
      >
        ${this.placeholder ? html`<option value="">${this.placeholder}</option>` : nothing}
        ${this.options.map(
          (option) =>
            html`<option value=${option.value} ?selected=${option.value === this.value}>${option.label}</option>`,
        )}
      </select>
      ${this.hint ? html`<span id="hint" class="hint">${this.hint}</span>` : nothing}
      ${this.error ? html`<span id="error" class="error" role="alert">${this.error}</span>` : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-select-field': MosSelectField;
  }
}
