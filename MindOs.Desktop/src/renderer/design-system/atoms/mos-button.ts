/**
 * `<mos-button>`: the one button. Primary, secondary or quiet; shows a spinner while busy.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';
import './mos-spinner';

/**
 * A button. Clicks bubble as a normal `click` event.
 *
 * @property variant - `primary` (one per view), `secondary`, or `quiet` (text-only).
 * @property busy - Shows a spinner and blocks clicks; the label stays for screen readers.
 * @property disabled - Disables the button.
 * @property type - `button` or `submit` (submits the closest form in the host's tree).
 */
@customElement('mos-button')
export class MosButton extends MosElement {
  @property({ reflect: true }) variant: 'primary' | 'secondary' | 'quiet' = 'secondary';
  @property({ type: Boolean, reflect: true }) busy = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property() type: 'button' | 'submit' = 'button';

  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }
      button {
        min-height: var(--mos-target-min);
        min-width: 72px;
        padding: 0 var(--mos-space-4);
        border-radius: var(--mos-radius-md);
        border: 1px solid var(--mos-border);
        background: var(--mos-surface-2);
        color: var(--mos-text);
        font: inherit;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--mos-space-2);
        transition: background var(--mos-motion-fast) var(--mos-ease-out);
        width: 100%;
      }
      :host([variant='primary']) button {
        background: var(--mos-color-accent);
        border-color: var(--mos-color-accent-strong);
        color: var(--mos-text-on-accent);
        font-weight: 600;
      }
      :host([variant='quiet']) button {
        border-color: transparent;
        background: transparent;
      }
      button:hover:not(:disabled) {
        filter: brightness(0.96);
      }
      button:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
    `,
  ];

  override render() {
    return html`<button
      part="button"
      type=${this.type}
      ?disabled=${this.disabled || this.busy}
      aria-busy=${this.busy ? 'true' : 'false'}
      @click=${(event: Event) => {
        this.onClick(event);
      }}
    >
      ${this.busy ? html`<mos-spinner size="14"></mos-spinner>` : null}<slot></slot>
    </button>`;
  }

  private onClick(event: Event): void {
    if (this.type === 'submit') {
      // Shadow DOM isolates the button from the light-DOM form, so submit it explicitly.
      event.preventDefault();
      this.closest('form')?.requestSubmit();
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-button': MosButton;
  }
}
