/**
 * `<mos-dialog>`: the frame of both dialogs. Title, one line of context, the task, nothing else.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';

/**
 * A dialog layout: one task per dialog, no navigation.
 *
 * @property heading - The dialog's title (an `h1`).
 * @property description - One sentence of context under the title.
 * @slot - The dialog's content.
 */
@customElement('mos-dialog')
export class MosDialog extends MosElement {
  @property() heading = '';
  @property() description = '';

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
    `,
  ];

  override render() {
    return html`<main>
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
