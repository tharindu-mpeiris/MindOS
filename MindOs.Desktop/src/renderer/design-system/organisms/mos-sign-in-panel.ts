/**
 * `<mos-sign-in-panel>`: the provider buttons, the "finish in your browser" state, and errors.
 */
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emit } from '../foundations/events';
import { baseStyles, MosElement } from '../foundations/mos-element';
import '../atoms/mos-button';
import '../atoms/mos-spinner';

/** One sign-in provider. */
export interface ProviderChoice {
  readonly id: 'google' | 'microsoft';
  readonly label: string;
}

/** The text the panel shows (from the page's strings). */
export interface SignInPanelLabels {
  readonly waiting: string;
  readonly noProviders: string;
  readonly cancel: string;
}

/**
 * Sign-in choices.
 *
 * @property providers - Configured providers, as button labels.
 * @property status - `idle` (choose), `loading` (fetching providers), `waiting` (in the browser).
 * @property error - A failure to show, assertively.
 * @property labels - Fixed text.
 * @fires mos-provider - `{ id }` when a provider is chosen.
 * @fires mos-cancel - When the user cancels.
 */
@customElement('mos-sign-in-panel')
export class MosSignInPanel extends MosElement {
  @property({ attribute: false }) providers: readonly ProviderChoice[] = [];
  @property() status: 'idle' | 'loading' | 'waiting' = 'loading';
  @property() error = '';
  @property({ attribute: false }) labels: SignInPanelLabels = {
    waiting: 'Finish signing in in your browser…',
    noProviders: 'Sign-in isn’t available.',
    cancel: 'Cancel',
  };

  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        gap: var(--mos-space-3);
      }
      .waiting {
        display: flex;
        align-items: center;
        gap: var(--mos-space-3);
        padding: var(--mos-space-4);
        border-radius: var(--mos-radius-md);
        background: var(--mos-surface-2);
        border: 1px solid var(--mos-border);
      }
      .error {
        color: var(--mos-text-danger);
      }
      mos-button {
        display: block;
      }
    `,
  ];

  override render() {
    const error = this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
    if (this.status === 'loading') return html`<mos-spinner size="20"></mos-spinner>`;
    if (this.status === 'waiting') {
      return html`<div class="waiting" role="status">
          <mos-spinner size="18"></mos-spinner><span>${this.labels.waiting}</span>
        </div>
        <mos-button variant="quiet" @click=${() => { emit(this, 'mos-cancel'); }}>${this.labels.cancel}</mos-button>`;
    }
    if (!this.providers.length) {
      return html`${error}<p>${this.labels.noProviders}</p>
        <mos-button @click=${() => { emit(this, 'mos-cancel'); }}>${this.labels.cancel}</mos-button>`;
    }
    return html`${error}${this.providers.map(
      (provider, index) =>
        html`<mos-button
          variant=${index === 0 ? 'primary' : 'secondary'}
          @click=${() => {
            emit(this, 'mos-provider', { id: provider.id });
          }}
          >${provider.label}</mos-button
        >`,
    )}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-sign-in-panel': MosSignInPanel;
  }
}
