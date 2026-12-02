/**
 * `<mos-tabs>`: a segmented tab bar with one panel per tab, following the WAI-ARIA tabs pattern.
 */
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { emit } from '../foundations/events';
import { baseStyles, MosElement } from '../foundations/mos-element';

/** One tab. Its panel is the light-DOM child with `slot` equal to `id`. */
export interface TabItem {
  readonly id: string;
  readonly label: string;
}

/**
 * Tabs. Panels are slotted by tab id; only the selected one is shown.
 *
 * Tabs and panels live in the same shadow root so `aria-controls` / `aria-labelledby` resolve.
 * Arrow keys, Home and End move between tabs (roving tabindex), selecting as they go.
 *
 * @property tabs - The tabs, in order.
 * @property selected - The selected tab id.
 * @property label - Accessible name of the tab list.
 * @fires mos-tab-change - `{ id }` when the user selects a tab.
 */
@customElement('mos-tabs')
export class MosTabs extends MosElement {
  @property({ attribute: false }) tabs: readonly TabItem[] = [];
  @property() selected = '';
  @property() label = '';

  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        gap: var(--mos-space-5);
      }
      [role='tablist'] {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: 1fr;
        gap: var(--mos-space-1);
        padding: var(--mos-space-1);
        border-radius: var(--mos-radius-lg);
        background: color-mix(in srgb, var(--mos-border) 45%, var(--mos-surface-1));
      }
      [role='tab'] {
        min-height: 36px;
        padding: 0 var(--mos-space-3);
        border: 0;
        border-radius: calc(var(--mos-radius-lg) - var(--mos-space-1));
        background: transparent;
        color: var(--mos-text-muted);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        transition:
          background var(--mos-motion-fast) var(--mos-ease-out),
          color var(--mos-motion-fast) var(--mos-ease-out);
      }
      [role='tab']:hover {
        color: var(--mos-text);
      }
      [role='tab'][aria-selected='true'] {
        background: var(--mos-surface-2);
        color: var(--mos-text);
        box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
      }
      [role='tabpanel'][hidden] {
        display: none;
      }
    `,
  ];

  override render() {
    return html`<div role="tablist" aria-label=${this.label} @keydown=${this.onKeydown}>
        ${this.tabs.map((tab) => {
          const active = tab.id === this.selected;
          return html`<button
            role="tab"
            id="tab-${tab.id}"
            aria-selected=${active ? 'true' : 'false'}
            aria-controls="panel-${tab.id}"
            tabindex=${active ? 0 : -1}
            @click=${() => {
              this.choose(tab.id);
            }}
          >
            ${tab.label}
          </button>`;
        })}
      </div>
      ${this.tabs.map(
        (tab) =>
          html`<div
            role="tabpanel"
            id="panel-${tab.id}"
            aria-labelledby="tab-${tab.id}"
            ?hidden=${tab.id !== this.selected}
          >
            <slot name=${tab.id}></slot>
          </div>`,
      )}`;
  }

  private choose(id: string): void {
    if (id !== this.selected) emit(this, 'mos-tab-change', { id });
  }

  private readonly onKeydown = (event: KeyboardEvent): void => {
    const count = this.tabs.length;
    const current = this.tabs.findIndex((tab) => tab.id === this.selected);
    const next: Record<string, number> = {
      ArrowRight: (current + 1) % count,
      ArrowLeft: (current - 1 + count) % count,
      Home: 0,
      End: count - 1,
    };
    const index = next[event.key];
    const target = index === undefined ? undefined : this.tabs[index];
    if (!target) return;
    event.preventDefault();
    this.choose(target.id);
    // Focus follows selection once the new tab has rendered with tabindex 0.
    void this.updateComplete.then(() => {
      this.renderRoot.querySelector<HTMLElement>(`#tab-${target.id}`)?.focus();
    });
  };
}

declare global {
  interface HTMLElementTagNameMap {
    'mos-tabs': MosTabs;
  }
}
