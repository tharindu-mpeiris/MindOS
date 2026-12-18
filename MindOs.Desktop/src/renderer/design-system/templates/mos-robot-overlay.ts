/**
 * `<mos-robot-overlay>`: the layout of the robot's surface. No background and no chrome: the
 * robot in one corner, and the speech bubble (when shown) filling the rest.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';

/**
 * Places the `robot` and `bubble` slots according to the robot's anchor, which the main process
 * chooses so the surface grows towards the screen's open side.
 *
 * @property anchor - Which corner of the surface the robot occupies.
 */
@customElement('mos-robot-overlay')
export class MosRobotOverlay extends MosElement {
  @property({ reflect: true }) anchor: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' =
    'bottom-right';

  static override styles = [
    baseStyles,
    css`
      :host {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        align-items: flex-end;
        background: transparent;
      }
      :host([anchor^='top']) {
        flex-direction: column-reverse;
      }
      :host([anchor$='left']) {
        align-items: flex-start;
      }
      .robot {
        width: 140px;
        height: 160px;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        flex: none;
      }
      /* The box around the robot lets clicks through; the drawing itself takes them. */
      ::slotted([slot='robot']) {
        pointer-events: none;
      }
      :host([anchor^='top']) .robot {
        align-items: flex-start;
      }
    `,
  ];

  override render() {
    return html`<slot name="bubble"></slot>
      <div class="robot"><slot name="robot"></slot></div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-robot-overlay': MosRobotOverlay;
  }
}
