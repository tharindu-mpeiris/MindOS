/**
 * `<mos-brand-mark>`: the MindOS mark, a small chrome head with the robot's visor and eyes.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';

/**
 * The brand mark. Decorative: pair it with a visible product name.
 *
 * @property size - Width and height in pixels.
 */
@customElement('mos-brand-mark')
export class MosBrandMark extends MosElement {
  @property({ type: Number }) size = 56;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
        line-height: 0;
      }
      .head {
        fill: var(--mos-chrome-1);
        stroke: var(--mos-chrome-3);
      }
      .visor {
        fill: var(--mos-color-visor);
      }
      .eye {
        fill: var(--mos-color-accent);
      }
    `,
  ];

  override render() {
    return html`<svg
      aria-hidden="true"
      width=${this.size}
      height=${this.size}
      viewBox="0 0 64 64"
      focusable="false"
    >
      <rect class="head" x="4" y="8" width="56" height="48" rx="18" stroke-width="2" />
      <rect class="visor" x="12" y="18" width="40" height="26" rx="12" />
      <circle class="eye" cx="24" cy="31" r="4.5" />
      <circle class="eye" cx="40" cy="31" r="4.5" />
    </svg>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-brand-mark': MosBrandMark;
  }
}
