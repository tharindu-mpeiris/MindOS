/**
 * Screen-reader announcements through one live region per page.
 */
let region: HTMLElement | undefined;

/**
 * Announce a message.
 *
 * @param message - What to say.
 * @param priority - `polite` waits for a pause; `assertive` interrupts (errors only).
 */
export function announce(message: string, priority: 'polite' | 'assertive' = 'polite'): void {
  if (!region) {
    region = document.createElement('div');
    region.style.cssText =
      'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
    document.body.append(region);
  }
  region.setAttribute('aria-live', priority);
  // Clearing first makes a repeated message announce again.
  region.textContent = '';
  requestAnimationFrame(() => {
    if (region) region.textContent = message;
  });
}
