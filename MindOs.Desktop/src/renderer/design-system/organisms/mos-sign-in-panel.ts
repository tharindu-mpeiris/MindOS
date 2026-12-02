/**
 * `<mos-sign-in-panel>`: the provider buttons, the "finish in your browser" state, and errors.
 */
import { css, html, nothing, svg } from 'lit';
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
  readonly loading: string;
  readonly waiting: string;
  readonly waitingHint: string;
  readonly noProviders: string;
  readonly noProvidersHint: string;
  readonly secureNote: string;
  readonly retry: string;
  readonly cancel: string;
}

/**
 * Provider logos. These are the providers' own marks, in their brand colours, because their
 * sign-in guidelines ask for the logo rather than a generic icon.
 */
const PROVIDER_LOGOS: Record<ProviderChoice['id'], ReturnType<typeof svg>> = {
  google: svg`<path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z"/>
    <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/>
    <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z"/>
    <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9z"/>`,
  microsoft: svg`<path fill="#F25022" d="M1 1h10.5v10.5H1z"/><path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z"/>
    <path fill="#00A4EF" d="M1 12.5h10.5V23H1z"/><path fill="#FFB900" d="M12.5 12.5H23V23H12.5z"/>`,
};

/**
 * Sign-in choices.
 *
 * @property providers - Configured providers, as button labels.
 * @property status - `idle` (choose), `loading` (fetching providers), `waiting` (in the browser).
 * @property error - A failure to show, assertively.
 * @property labels - Fixed text.
 * @fires mos-provider - `{ id }` when a provider is chosen.
 * @fires mos-retry - When the user asks to look for providers again.
 * @fires mos-cancel - When the user cancels.
 */
@customElement('mos-sign-in-panel')
export class MosSignInPanel extends MosElement {
  @property({ attribute: false }) providers: readonly ProviderChoice[] = [];
  @property() status: 'idle' | 'loading' | 'waiting' = 'loading';
  @property() error = '';
  @property({ attribute: false }) labels: SignInPanelLabels = {
    loading: 'Loading sign-in options…',
    waiting: 'Finish signing in in your browser…',
    waitingHint: 'This window closes by itself when you’re done.',
    noProviders: 'Sign-in isn’t available.',
    noProvidersHint: '',
    secureNote: 'You’ll finish in your browser.',
    retry: 'Try again',
    cancel: 'Cancel',
  };

  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        gap: var(--mos-space-3);
      }
      p {
        margin: 0;
      }

      /* Provider buttons: equal weight, roomy touch targets. */
      .provider::part(button) {
        min-height: 44px;
        border-radius: var(--mos-radius-lg);
        font-weight: 600;
        gap: var(--mos-space-3);
        transition:
          background var(--mos-motion-fast) var(--mos-ease-out),
          border-color var(--mos-motion-fast) var(--mos-ease-out),
          transform var(--mos-motion-fast) var(--mos-ease-out);
      }
      .provider::part(button):hover {
        border-color: var(--mos-color-accent-strong);
      }
      .provider::part(button):active {
        transform: scale(0.98);
      }
      .provider svg {
        flex: none;
      }

      .note {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--mos-space-2);
        margin-top: var(--mos-space-2);
        color: var(--mos-text-muted);
        font-size: var(--mos-font-size-sm);
      }
      .note svg {
        flex: none;
        stroke: currentColor;
      }

      /* Shared card for the waiting and empty states. */
      .card {
        display: grid;
        justify-items: center;
        gap: var(--mos-space-2);
        padding: var(--mos-space-6) var(--mos-space-5);
        border-radius: var(--mos-radius-lg);
        background: var(--mos-surface-2);
        border: 1px solid var(--mos-border);
        text-align: center;
      }
      .card .title {
        font-weight: 600;
      }
      .card .hint {
        color: var(--mos-text-muted);
        font-size: var(--mos-font-size-sm);
        line-height: 1.45;
      }
      .badge {
        display: grid;
        place-items: center;
        width: 48px;
        height: 48px;
        margin-bottom: var(--mos-space-2);
        border-radius: var(--mos-radius-pill);
        color: var(--mos-color-accent-strong);
        background: color-mix(in srgb, var(--mos-color-accent) 16%, transparent);
      }
      .badge svg {
        stroke: currentColor;
      }

      .error {
        display: flex;
        align-items: flex-start;
        gap: var(--mos-space-2);
        padding: var(--mos-space-3);
        border-radius: var(--mos-radius-md);
        color: var(--mos-text-danger);
        background: color-mix(in srgb, var(--mos-color-danger) 10%, transparent);
        border: 1px solid color-mix(in srgb, var(--mos-color-danger) 35%, transparent);
        line-height: 1.4;
      }
      .error svg {
        flex: none;
        margin-top: 1px;
        stroke: currentColor;
      }

      /* Loading skeleton: the shape of what's coming, so nothing jumps when it arrives. */
      .skeleton {
        height: 44px;
        border-radius: var(--mos-radius-lg);
        background: linear-gradient(
          90deg,
          var(--mos-surface-2) 0%,
          color-mix(in srgb, var(--mos-border) 60%, var(--mos-surface-2)) 50%,
          var(--mos-surface-2) 100%
        );
        background-size: 200% 100%;
        border: 1px solid var(--mos-border);
        animation: shimmer 1.4s linear infinite;
      }
      @keyframes shimmer {
        to {
          background-position: -200% 0;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .skeleton {
          animation: none;
        }
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      .actions {
        display: grid;
        gap: var(--mos-space-2);
      }
      mos-button {
        display: block;
      }
    `,
  ];

  override render() {
    const error = this.error
      ? html`<p class="error" role="alert">${this.icon('alert', 16)}<span>${this.error}</span></p>`
      : nothing;
    const cancel = html`<mos-button variant="quiet" @click=${() => { emit(this, 'mos-cancel'); }}
      >${this.labels.cancel}</mos-button
    >`;

    if (this.status === 'loading') {
      return html`<div role="status" aria-busy="true">
          <span class="visually-hidden">${this.labels.loading}</span>
        </div>
        <div class="skeleton" aria-hidden="true"></div>
        <div class="skeleton" aria-hidden="true"></div>`;
    }
    if (this.status === 'waiting') {
      return html`<div class="card" role="status">
          <div class="badge"><mos-spinner size="22"></mos-spinner></div>
          <p class="title">${this.labels.waiting}</p>
          <p class="hint">${this.labels.waitingHint}</p>
        </div>
        ${cancel}`;
    }
    if (!this.providers.length) {
      return html`${error}
        <div class="card">
          <div class="badge">${this.icon('plug', 22)}</div>
          <p class="title">${this.labels.noProviders}</p>
          ${this.labels.noProvidersHint ? html`<p class="hint">${this.labels.noProvidersHint}</p>` : nothing}
        </div>
        <div class="actions">
          <mos-button @click=${() => { emit(this, 'mos-retry'); }}>${this.labels.retry}</mos-button>
          ${cancel}
        </div>`;
    }
    return html`${error}${this.providers.map(
        (provider) =>
          html`<mos-button
            class="provider"
            @click=${() => {
              emit(this, 'mos-provider', { id: provider.id });
            }}
            ><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" focusable="false">
              ${PROVIDER_LOGOS[provider.id]}</svg
            >${provider.label}</mos-button
          >`,
      )}
      <p class="note">${this.icon('lock', 14)}<span>${this.labels.secureNote}</span></p>`;
  }

  /** A small decorative line icon (stroke follows `currentColor`). */
  private icon(name: 'alert' | 'lock' | 'plug', size: number) {
    const paths = {
      alert: svg`<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>`,
      lock: svg`<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`,
      plug: svg`<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>`,
    };
    return html`<svg
      aria-hidden="true"
      width=${size}
      height=${size}
      viewBox="0 0 24 24"
      fill="none"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      focusable="false"
    >
      ${paths[name]}
    </svg>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-sign-in-panel': MosSignInPanel;
  }
}
