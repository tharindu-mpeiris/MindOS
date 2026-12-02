/**
 * `<mos-badge>`: a short status label, such as "Key saved".
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';

/**
 * A badge. Its text is its content; `tone` only adds colour, never meaning.
 *
 * @property tone - `neutral` or `success`.
 */
@customElement('mos-badge')
export class MosBadge extends MosElement {
  @property({ reflect: true }) tone: 'neutral' | 'success' = 'neutral';

  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        align-items: center;
        padding: 0 var(--mos-space-2);
        min-height: 20px;
        border-radius: var(--mos-radius-pill);
        font-size: var(--mos-font-size-sm);
        background: var(--mos-surface-1);
        color: var(--mos-text-muted);
        border: 1px solid var(--mos-border);
      }
      :host([tone='success']) {
        color: var(--mos-text);
        border-color: var(--mos-color-speak);
      }
    `,
  ];

  override render() {
    return html`<slot></slot>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-badge': MosBadge;
  }
}
