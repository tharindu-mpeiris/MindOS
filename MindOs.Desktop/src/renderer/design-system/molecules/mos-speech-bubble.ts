/**
 * `<mos-speech-bubble>`: the robot's last line, optionally with Yes / Not now buttons.
 */
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emit } from '../foundations/events';
import { baseStyles, MosElement } from '../foundations/mos-element';

/** A choice shown under the text. */
export interface BubbleChoice {
  readonly id: string;
  readonly label: string;
}

/**
 * A speech bubble. Announced politely to screen readers by the page, not here, so a bubble that
 * updates word by word isn't read out repeatedly.
 *
 * @property text - What the robot said.
 * @property choices - Buttons to offer (for example Yes / Not now).
 * @property tail - Which side the tail points to (towards the robot).
 * @fires mos-choice - `{ id }` when a choice is clicked.
 * @fires mos-dismiss - When `Escape` is pressed inside the bubble.
 */
@customElement('mos-speech-bubble')
export class MosSpeechBubble extends MosElement {
  @property() text = '';
  @property({ attribute: false }) choices: readonly BubbleChoice[] = [];
  @property({ reflect: true }) tail: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' =
    'bottom-right';

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        /* A fixed width, so the bubble is measured at its natural size rather than squeezed
           into the robot's surface; the surface then grows to fit it. */
        width: 260px;
      }
      .bubble {
        background: var(--mos-surface-bubble);
        color: var(--mos-text-bubble);
        border: 1px solid color-mix(in srgb, var(--mos-color-accent) 45%, transparent);
        box-shadow:
          0 8px 24px rgb(0 0 0 / 0.35),
          0 0 16px color-mix(in srgb, var(--mos-color-accent) 20%, transparent);
        border-radius: var(--mos-radius-lg);
        padding: var(--mos-space-3) var(--mos-space-4);
        line-height: 1.45;
        animation: pop var(--mos-motion-base) var(--mos-ease-out);
      }
      :host([tail='bottom-right']) .bubble {
        border-bottom-right-radius: var(--mos-radius-sm);
      }
      :host([tail='bottom-left']) .bubble {
        border-bottom-left-radius: var(--mos-radius-sm);
      }
      :host([tail='top-right']) .bubble {
        border-top-right-radius: var(--mos-radius-sm);
      }
      :host([tail='top-left']) .bubble {
        border-top-left-radius: var(--mos-radius-sm);
      }
      .choices {
        display: flex;
        gap: var(--mos-space-2);
        margin-top: var(--mos-space-3);
      }
      button {
        min-height: var(--mos-target-min);
        padding: 0 var(--mos-space-3);
        border-radius: var(--mos-radius-md);
        border: 1px solid color-mix(in srgb, var(--mos-color-accent) 60%, transparent);
        background: transparent;
        color: var(--mos-text-bubble);
        font: inherit;
        cursor: pointer;
      }
      button:first-child {
        background: var(--mos-color-accent);
        color: var(--mos-text-on-accent);
        font-weight: 600;
      }
      @keyframes pop {
        from {
          opacity: 0;
          transform: translateY(4px) scale(0.98);
        }
      }
    `,
  ];

  override render() {
    return html`<div
      class="bubble"
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === 'Escape') emit(this, 'mos-dismiss');
      }}
    >
      <div>${this.text}</div>
      ${this.choices.length
        ? html`<div class="choices">
            ${this.choices.map(
              (choice) =>
                html`<button type="button" @click=${() => {
                  emit(this, 'mos-choice', { id: choice.id });
                }}>${choice.label}</button>`,
            )}
          </div>`
        : nothing}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-speech-bubble': MosSpeechBubble;
  }
}
