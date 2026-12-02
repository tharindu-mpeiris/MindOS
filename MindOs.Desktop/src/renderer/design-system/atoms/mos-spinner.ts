/**
 * `<mos-spinner>`: an indeterminate progress indicator. Decorative; pair it with text.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';

/**
 * A small spinner.
 *
 * @property size - Diameter in pixels.
 */
@customElement('mos-spinner')
export class MosSpinner extends MosElement {
  @property({ type: Number }) size = 16;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
        line-height: 0;
      }
      span {
        display: inline-block;
        border-radius: 50%;
        border: 2px solid currentColor;
        border-right-color: transparent;
        animation: spin 0.8s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        span {
          animation-duration: 2.4s;
        }
      }
    `,
  ];

  override render() {
    return html`<span
      aria-hidden="true"
      style="width:${this.size}px;height:${this.size}px"
    ></span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-spinner': MosSpinner;
  }
}
