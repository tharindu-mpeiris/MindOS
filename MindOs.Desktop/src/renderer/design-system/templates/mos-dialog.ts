/**
 * `<mos-dialog>`: the frame of both dialogs. Title, one line of context, the task, nothing else.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';
import '../atoms/mos-brand-mark';

/**
 * A dialog layout: one task per dialog, no navigation.
 *
 * @property heading - The dialog's title (an `h1`).
 * @property description - One sentence of context under the title.
 * @property variant - `default` (title top-left, task below) or `hero` (brand mark, centred,
 *   width-capped column for a single focused choice such as sign-in).
 * @slot - The dialog's content.
 */
@customElement('mos-dialog')
export class MosDialog extends MosElement {
  @property() heading = '';
  @property() description = '';
  @property({ reflect: true }) variant: 'default' | 'hero' = 'default';

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        padding: var(--mos-space-6);
        min-height: 100vh;
        background: var(--mos-surface-1);
        color: var(--mos-text);
      }
      h1 {
        font-size: var(--mos-font-size-lg);
        font-weight: 600;
        margin: 0 0 var(--mos-space-2);
      }
      p {
        margin: 0 0 var(--mos-space-6);
        color: var(--mos-text-muted);
        line-height: 1.45;
      }

      /* Hero: one focused choice, centred in a fluid column that stays readable from a narrow
         phone-width viewport up to a wide window. */
      :host([variant='hero']) {
        display: grid;
        place-items: center;
        padding: clamp(var(--mos-space-4), 6vw, var(--mos-space-6));
        background:
          radial-gradient(
            120% 60% at 50% 0%,
            color-mix(in srgb, var(--mos-color-accent) 16%, transparent),
            transparent 70%
          ),
          var(--mos-surface-1);
      }
      :host([variant='hero']) main {
        width: 100%;
        max-width: 400px;
        display: grid;
        justify-items: center;
        text-align: center;
        animation: enter var(--mos-motion-base) var(--mos-ease-out) both;
      }
      :host([variant='hero']) mos-brand-mark {
        margin-bottom: var(--mos-space-4);
        filter: drop-shadow(0 6px 14px color-mix(in srgb, var(--mos-color-accent) 30%, transparent));
      }
      :host([variant='hero']) h1 {
        font-size: clamp(var(--mos-font-size-lg), 5vw, 24px);
        letter-spacing: -0.01em;
      }
      :host([variant='hero']) p {
        max-width: 32ch;
      }
      :host([variant='hero']) ::slotted(*) {
        width: 100%;
        text-align: start;
      }
      @keyframes enter {
        from {
          opacity: 0;
          transform: translateY(6px);
        }
      }
    `,
  ];

  override render() {
    return html`<main>
      ${this.variant === 'hero' ? html`<mos-brand-mark></mos-brand-mark>` : null}
      <h1>${this.heading}</h1>
      ${this.description ? html`<p>${this.description}</p>` : null}
      <slot></slot>
    </main>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-dialog': MosDialog;
  }
}
