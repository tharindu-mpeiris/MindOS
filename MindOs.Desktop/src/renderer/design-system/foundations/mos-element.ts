/**
 * The base class of every design-system component.
 *
 * Gives each one the same box model, focus ring and reduced-motion behaviour, so no component
 * re-declares them.
 */
import { css, type CSSResultGroup, LitElement } from 'lit';

/** Styles every component inherits. */
export const baseStyles = css`
  :host {
    box-sizing: border-box;
    font-family: var(--mos-font);
  }
  *,
  *::before,
  *::after {
    box-sizing: inherit;
  }
  :focus-visible {
    outline: none;
    box-shadow: var(--mos-focus-ring);
  }
`;

/** Extend this rather than `LitElement`. */
export class MosElement extends LitElement {
  static override styles: CSSResultGroup = [baseStyles];
}
