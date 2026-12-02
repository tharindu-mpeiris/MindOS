/**
 * `<mos-voice-settings-form>`: voice → speaking speed → thinking sound → save, with every state.
 */
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emit } from '../foundations/events';
import { baseStyles, MosElement } from '../foundations/mos-element';
import '../atoms/mos-button';

/** A voice the form offers. */
export interface VoiceChoice {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
}

/** Speaking pace. */
export type SpeechSpeed = 'slow' | 'normal' | 'fast';

/** Where an async step is. */
type StepStatus = 'idle' | 'loading' | 'success' | 'error';

/** The text the form shows (the page passes `strings.voiceSettings`). */
export interface VoiceSettingsLabels {
  readonly voice: string;
  readonly speed: string;
  readonly speeds: Readonly<Record<SpeechSpeed, string>>;
  readonly thinkingSound: string;
  readonly thinkingSoundHint: string;
  readonly loading: string;
  readonly save: string;
  readonly cancel: string;
  readonly retry: string;
}

const SPEEDS: readonly SpeechSpeed[] = ['slow', 'normal', 'fast'];

/**
 * The voice settings form. Purely presentational: the page owns the data and the calls.
 *
 * @fires mos-voice-change - `{ voice }`.
 * @fires mos-speed-change - `{ speed }`.
 * @fires mos-thinking-sound-change - `{ enabled }`.
 * @fires mos-save - Save the choice.
 * @fires mos-retry - Load the preferences again after a failure.
 * @fires mos-cancel - Close without saving.
 */
@customElement('mos-voice-settings-form')
export class MosVoiceSettingsForm extends MosElement {
  @property({ attribute: false }) voices: readonly VoiceChoice[] = [];
  @property() voice = '';
  @property() speed: SpeechSpeed = 'normal';
  @property({ type: Boolean }) thinkingSound = true;
  @property() loadStatus: StepStatus = 'loading';
  @property() saveStatus: StepStatus = 'idle';
  @property() error = '';
  @property({ attribute: false }) labels!: VoiceSettingsLabels;

  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      form {
        display: grid;
        gap: var(--mos-space-5);
      }
      fieldset {
        border: 0;
        padding: 0;
        margin: 0;
        display: grid;
        gap: var(--mos-space-2);
        min-width: 0;
      }
      legend {
        font-weight: 600;
        padding: 0;
        margin-bottom: var(--mos-space-2);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      /* Voice cards: two columns where there's room, one on a narrow window. */
      .voices {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
        gap: var(--mos-space-2);
      }
      .voice {
        position: relative;
        display: flex;
        align-items: center;
        gap: var(--mos-space-3);
        min-height: 56px;
        padding: var(--mos-space-2) var(--mos-space-3);
        border-radius: var(--mos-radius-lg);
        border: 1px solid var(--mos-border);
        background: var(--mos-surface-2);
        cursor: pointer;
        transition:
          border-color var(--mos-motion-fast) var(--mos-ease-out),
          box-shadow var(--mos-motion-fast) var(--mos-ease-out);
      }
      .voice:hover {
        border-color: var(--mos-color-accent-strong);
      }
      .voice:has(input:checked) {
        border-color: var(--mos-color-accent-strong);
        box-shadow: inset 0 0 0 1px var(--mos-color-accent-strong);
        background: color-mix(in srgb, var(--mos-color-accent) 8%, var(--mos-surface-2));
      }
      .voice:has(input:focus-visible) {
        box-shadow: var(--mos-focus-ring);
      }
      .avatar {
        flex: none;
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        border-radius: var(--mos-radius-pill);
        background: var(--mos-color-visor);
        color: var(--mos-color-accent);
        font-weight: 600;
      }
      .voice-text {
        display: grid;
        min-width: 0;
      }
      .voice-name {
        font-weight: 600;
      }
      .voice-description {
        color: var(--mos-text-muted);
        font-size: var(--mos-font-size-sm);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      /* Speed: a segmented control built on native radios. */
      .segmented {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--mos-space-1);
        padding: var(--mos-space-1);
        border-radius: var(--mos-radius-lg);
        background: color-mix(in srgb, var(--mos-border) 45%, var(--mos-surface-1));
      }
      .segment {
        display: grid;
        place-items: center;
        min-height: 36px;
        border-radius: calc(var(--mos-radius-lg) - var(--mos-space-1));
        color: var(--mos-text-muted);
        font-weight: 600;
        cursor: pointer;
      }
      .segment:has(input:checked) {
        background: var(--mos-surface-2);
        color: var(--mos-text);
        box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
      }
      .segment:has(input:focus-visible) {
        box-shadow: var(--mos-focus-ring);
      }

      /* Thinking sound: a switch (native checkbox with role="switch"). */
      .toggle {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--mos-space-4);
        padding: var(--mos-space-3);
        border-radius: var(--mos-radius-lg);
        border: 1px solid var(--mos-border);
        background: var(--mos-surface-2);
        cursor: pointer;
      }
      .toggle-text {
        display: grid;
        gap: 2px;
      }
      .toggle-title {
        font-weight: 600;
      }
      .toggle-hint {
        color: var(--mos-text-muted);
        font-size: var(--mos-font-size-sm);
      }
      .switch {
        appearance: none;
        flex: none;
        position: relative;
        width: 40px;
        height: 22px;
        margin: 0;
        border-radius: var(--mos-radius-pill);
        background: var(--mos-chrome-3);
        cursor: pointer;
        transition: background var(--mos-motion-fast) var(--mos-ease-out);
      }
      .switch::after {
        content: '';
        position: absolute;
        top: 3px;
        left: 3px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: var(--mos-chrome-1);
        transition: transform var(--mos-motion-base) var(--mos-ease-out);
      }
      .switch:checked {
        background: var(--mos-color-accent-strong);
      }
      .switch:checked::after {
        transform: translateX(18px);
      }

      .skeleton {
        height: 56px;
        border-radius: var(--mos-radius-lg);
        border: 1px solid var(--mos-border);
        background: linear-gradient(
          90deg,
          var(--mos-surface-2) 0%,
          color-mix(in srgb, var(--mos-border) 60%, var(--mos-surface-2)) 50%,
          var(--mos-surface-2) 100%
        );
        background-size: 200% 100%;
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

      .banner {
        padding: var(--mos-space-3);
        border-radius: var(--mos-radius-md);
        border: 1px solid var(--mos-color-danger);
        color: var(--mos-text-danger);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--mos-space-3);
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--mos-space-2);
      }
    `,
  ];

  override render() {
    const l = this.labels;
    if (this.loadStatus === 'loading') {
      return html`<div role="status" aria-busy="true"><span class="visually-hidden">${l.loading}</span></div>
        <div class="voices" aria-hidden="true">
          ${[0, 1, 2, 3].map(() => html`<div class="skeleton"></div>`)}
        </div>`;
    }
    if (this.loadStatus === 'error') {
      return html`<div class="banner" role="alert">
          <span>${this.error}</span>
          <mos-button variant="quiet" @click=${() => { emit(this, 'mos-retry'); }}>${l.retry}</mos-button>
        </div>
        <div class="actions">
          <mos-button variant="quiet" @click=${() => { emit(this, 'mos-cancel'); }}>${l.cancel}</mos-button>
        </div>`;
    }
    return html`<form
      novalidate
      @submit=${(event: Event) => {
        event.preventDefault();
        if (this.voice) emit(this, 'mos-save');
      }}
    >
      <fieldset>
        <legend>${l.voice}</legend>
        <div class="voices">
          ${this.voices.map(
            (voice) => html`<label class="voice">
              <input
                class="visually-hidden"
                type="radio"
                name="voice"
                value=${voice.id}
                .checked=${this.voice === voice.id}
                @change=${() => {
                  emit(this, 'mos-voice-change', { voice: voice.id });
                }}
              />
              <span class="avatar" aria-hidden="true">${voice.displayName.charAt(0)}</span>
              <span class="voice-text">
                <span class="voice-name">${voice.displayName}</span>
                <span class="voice-description">${voice.description}</span>
              </span>
            </label>`,
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend>${l.speed}</legend>
        <div class="segmented">
          ${SPEEDS.map(
            (speed) => html`<label class="segment">
              <input
                class="visually-hidden"
                type="radio"
                name="speed"
                value=${speed}
                .checked=${this.speed === speed}
                @change=${() => {
                  emit(this, 'mos-speed-change', { speed });
                }}
              />
              <span>${l.speeds[speed]}</span>
            </label>`,
          )}
        </div>
      </fieldset>

      <label class="toggle">
        <span class="toggle-text">
          <span class="toggle-title">${l.thinkingSound}</span>
          <span class="toggle-hint">${l.thinkingSoundHint}</span>
        </span>
        <input
          class="switch"
          type="checkbox"
          role="switch"
          .checked=${this.thinkingSound}
          @change=${(event: Event) => {
            emit(this, 'mos-thinking-sound-change', {
              enabled: (event.target as HTMLInputElement).checked,
            });
          }}
        />
      </label>

      ${this.error ? html`<div class="banner" role="alert"><span>${this.error}</span></div>` : nothing}

      <div class="actions">
        <mos-button variant="quiet" @click=${() => { emit(this, 'mos-cancel'); }}>${l.cancel}</mos-button>
        <mos-button
          variant="primary"
          type="submit"
          .disabled=${!this.voice}
          .busy=${this.saveStatus === 'loading'}
          >${l.save}</mos-button
        >
      </div>
    </form>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-voice-settings-form': MosVoiceSettingsForm;
  }
}
