/**
 * `<mos-secret-field>`: a masked input for an API key, with a reveal toggle and a "saved" state.
 */
import { css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { emit } from '../foundations/events';
import { baseStyles, MosElement } from '../foundations/mos-element';
import '../atoms/mos-badge';

/**
 * A secret input. The value is never reflected to an attribute, and autocomplete and spellcheck
 * are off so the key isn't stored or sent anywhere by the browser engine.
 *
 * @property label - Visible label.
 * @property value - The typed key.
 * @property saved - A key is already stored; leaving the field blank keeps it.
 * @property hint - Help text, such as the key's expected prefix.
 * @property error - Error text; marks the field invalid.
 * @property savedHint - Hint shown while a key is saved and the field is empty.
 * @property showLabel - Reveal button text.
 * @property hideLabel - Conceal button text.
 * @fires mos-input - `{ value }` on every keystroke.
 */
@customElement('mos-secret-field')
export class MosSecretField extends MosElement {
  @property() label = '';
  @property({ attribute: false }) value = '';
  @property({ type: Boolean }) saved = false;
  @property() hint = '';
  @property() error = '';
  @property() savedHint = 'Saved ✓ — leave blank to keep';
  @property() showLabel = 'Show key';
  @property() hideLabel = 'Hide key';
  @state() private revealed = false;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        gap: var(--mos-space-1);
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--mos-space-2);
      }
      label {
        font-weight: 600;
      }
      .row {
        display: flex;
        gap: var(--mos-space-2);
      }
      input {
        flex: 1;
        min-height: var(--mos-target-min);
        border-radius: var(--mos-radius-md);
        border: 1px solid var(--mos-border);
        background: var(--mos-surface-2);
        color: var(--mos-text);
        font: inherit;
        padding: 0 var(--mos-space-2);
      }
      input[aria-invalid='true'] {
        border-color: var(--mos-color-danger);
      }
      button {
        min-height: var(--mos-target-min);
        min-width: var(--mos-target-min);
        border-radius: var(--mos-radius-md);
        border: 1px solid var(--mos-border);
        background: var(--mos-surface-2);
        color: var(--mos-text);
        font: inherit;
        cursor: pointer;
        padding: 0 var(--mos-space-2);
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
    const hint = this.saved && !this.value ? this.savedHint : this.hint;
    const described = [hint ? 'hint' : '', this.error ? 'error' : ''].filter(Boolean).join(' ');
    return html`
      <div class="head">
        <label for="control">${this.label}</label>
        ${this.saved ? html`<mos-badge tone="success">Saved</mos-badge>` : nothing}
      </div>
      <div class="row">
        <input
          id="control"
          type=${this.revealed ? 'text' : 'password'}
          .value=${this.value}
          autocomplete="off"
          spellcheck="false"
          aria-invalid=${this.error ? 'true' : 'false'}
          aria-describedby=${described || nothing}
          @input=${(event: Event) => {
            emit(this, 'mos-input', { value: (event.target as HTMLInputElement).value.trim() });
          }}
        />
        <button
          type="button"
          aria-pressed=${this.revealed ? 'true' : 'false'}
          @click=${() => {
            this.revealed = !this.revealed;
          }}
        >
          ${this.revealed ? this.hideLabel : this.showLabel}
        </button>
      </div>
      ${hint ? html`<span id="hint" class="hint">${hint}</span>` : nothing}
      ${this.error ? html`<span id="error" class="error" role="alert">${this.error}</span>` : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-secret-field': MosSecretField;
  }
}
