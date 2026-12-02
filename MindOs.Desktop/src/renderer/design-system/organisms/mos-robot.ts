/**
 * `<mos-robot>`: the approved MindOS robot, with one look per voice state.
 *
 * Drawn in CSS rather than shipped as an image, so it re-tints per state and stays crisp at any
 * display scale. Only `transform` and `opacity` animate; animation stops for reduced motion.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { baseStyles, MosElement } from '../foundations/mos-element';

/** Every visual state the robot can show. */
export type RobotLook =
  | 'offline'
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'speaking'
  | 'error';

/**
 * The robot. Decorative to assistive technology: the page gives the interactive wrapper its
 * accessible name and announces state changes.
 *
 * @property look - Which state to show.
 */
@customElement('mos-robot')
export class MosRobot extends MosElement {
  @property({ reflect: true }) look: RobotLook = 'idle';

  static override styles = [
    baseStyles,
    css`
      :host {
        --tone: var(--mos-color-accent);
        display: block;
        width: 96px;
        height: 118px;
        filter: drop-shadow(0 10px 14px rgb(0 0 0 / 0.35));
      }
      :host([look='thinking']) {
        --tone: var(--mos-color-think);
      }
      :host([look='speaking']) {
        --tone: var(--mos-color-speak);
      }
      :host([look='error']),
      :host([look='offline']) {
        --tone: var(--mos-color-danger);
      }
      .bot {
        position: relative;
        width: 60px;
        display: flex;
        flex-direction: column;
        align-items: center;
        transform: scale(1.6);
        transform-origin: top left;
        margin-left: 4px;
      }
      .chrome {
        background: linear-gradient(135deg, var(--mos-chrome-1), var(--mos-chrome-2) 50%, var(--mos-chrome-3));
      }
      .head {
        position: relative;
        width: 50px;
        height: 39px;
        border-radius: 22px 22px 19px 19px;
        box-shadow: inset 0 -4px 8px rgb(30 64 110 / 0.35);
      }
      .ring {
        position: absolute;
        inset: -6px;
        border-radius: 26px;
        border: 1.5px solid color-mix(in srgb, var(--mos-color-accent) 60%, transparent);
        box-shadow: 0 0 10px color-mix(in srgb, var(--mos-color-accent) 55%, transparent);
        opacity: 0;
        transition: opacity var(--mos-motion-base) var(--mos-ease-out);
      }
      :host([look='listening']) .ring {
        opacity: 0.6;
      }
      :host([look='hearing']) .ring {
        opacity: 1;
        animation: pulse 1.2s ease-in-out infinite;
      }
      .visor {
        position: absolute;
        left: 5px;
        right: 5px;
        top: 8px;
        height: 20px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        background: linear-gradient(var(--mos-color-visor), var(--mos-color-visor-deep));
        box-shadow: inset 0 0 8px color-mix(in srgb, var(--tone) 35%, transparent);
        transition: padding var(--mos-motion-base) var(--mos-ease-out);
      }
      :host([look='thinking']) .visor {
        justify-content: flex-start;
        padding-left: 6px;
      }
      .eye {
        width: 8px;
        height: 10px;
        border-radius: 999px;
        background: radial-gradient(
          circle at 40% 35%,
          color-mix(in srgb, var(--tone) 55%, white),
          var(--tone)
        );
        box-shadow: 0 0 10px 2px color-mix(in srgb, var(--tone) 85%, transparent);
      }
      :host([look='idle']) .eye {
        animation: blink 5s ease-in-out infinite;
      }
      :host([look='connecting']) .eye {
        animation: glow 1s ease-in-out infinite alternate;
      }
      :host([look='thinking']) .eye {
        height: 7px;
      }
      :host([look='error']) .eye,
      :host([look='offline']) .eye {
        height: 3px;
        border-radius: 2px;
      }
      .ear {
        position: absolute;
        top: 12px;
        width: 8px;
        height: 13px;
        border-radius: 4px;
        background: linear-gradient(#e2e8f0, var(--mos-chrome-3));
      }
      .ear.left {
        left: -6px;
      }
      .ear.right {
        right: -6px;
      }
      .neck {
        width: 7px;
        height: 5px;
        background: linear-gradient(var(--mos-chrome-2), var(--mos-chrome-3));
      }
      .torso {
        position: relative;
        width: 42px;
        height: 28px;
        border-radius: 11px 11px 8px 8px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .badge {
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 0.06em;
        color: var(--tone);
        text-shadow: 0 0 8px color-mix(in srgb, var(--tone) 85%, transparent);
      }
      .meter {
        display: none;
        gap: 2px;
        align-items: center;
        height: 14px;
      }
      .meter i {
        width: 3px;
        height: 12px;
        border-radius: 2px;
        background: var(--mos-color-speak);
        box-shadow: 0 0 6px var(--mos-color-speak);
        animation: talk 0.6s ease-in-out infinite alternate;
        transform-origin: center;
      }
      .meter i:nth-child(2) {
        animation-delay: 0.15s;
      }
      .meter i:nth-child(3) {
        animation-delay: 0.3s;
      }
      .meter i:nth-child(4) {
        animation-delay: 0.1s;
      }
      .meter i:nth-child(5) {
        animation-delay: 0.25s;
      }
      :host([look='speaking']) .badge {
        display: none;
      }
      :host([look='speaking']) .meter {
        display: flex;
      }
      .arm {
        position: absolute;
        top: 4px;
        width: 6px;
        height: 19px;
        border-radius: 4px;
        background: linear-gradient(#e2e8f0, var(--mos-chrome-3));
      }
      .arm.left {
        left: -7px;
      }
      .arm.right {
        right: -7px;
      }
      @keyframes blink {
        0%,
        92%,
        100% {
          transform: scaleY(1);
        }
        96% {
          transform: scaleY(0.1);
        }
      }
      @keyframes glow {
        to {
          opacity: 0.45;
        }
      }
      @keyframes pulse {
        50% {
          transform: scale(1.06);
        }
      }
      @keyframes talk {
        from {
          transform: scaleY(0.35);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        * {
          animation: none !important;
        }
      }
    `,
  ];

  override render() {
    return html`<div class="bot" aria-hidden="true">
      <div class="head chrome">
        <div class="ring"></div>
        <div class="visor"><span class="eye"></span><span class="eye"></span></div>
        <div class="ear left"></div>
        <div class="ear right"></div>
      </div>
      <div class="neck"></div>
      <div class="torso chrome">
        <span class="badge">AI</span>
        <span class="meter"><i></i><i></i><i></i><i></i><i></i></span>
        <span class="arm left"></span>
        <span class="arm right"></span>
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-robot': MosRobot;
  }
}
