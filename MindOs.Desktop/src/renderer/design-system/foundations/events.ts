/**
 * Typed custom events. Design-system components communicate only by emitting these; they never
 * call features or the bridge.
 */

/**
 * Dispatch a composed, bubbling custom event from a component.
 *
 * @param target - The emitting component.
 * @param name - Event name, prefixed `mos-`.
 * @param detail - The event payload.
 */
export function emit<T>(target: EventTarget, name: `mos-${string}`, detail?: T): void {
  target.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
}
