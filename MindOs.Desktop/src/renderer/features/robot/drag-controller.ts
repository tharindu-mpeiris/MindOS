/**
 * Turns pointer input on the robot into either a click (talk) or a drag (move the robot).
 *
 * A pointer that moves less than {@link DRAG_THRESHOLD_PX} before release is a click. Anything
 * more is a drag, driven by the main process from screen-space deltas, so it works across
 * monitors at any scale.
 */

/** Movement below this many pixels still counts as a click. */
export const DRAG_THRESHOLD_PX = 4;

/** What the controller reports. */
export interface DragCallbacks {
  readonly onClick: () => void;
  readonly onDragStart: () => void;
  readonly onDragMove: (dx: number, dy: number) => void;
  readonly onDragEnd: () => void;
}

/**
 * Attach click/drag handling to an element.
 *
 * @param element - The robot's hit area.
 * @param callbacks - What to do on click and during a drag.
 * @returns A function that detaches the handlers.
 */
export function attachDrag(element: HTMLElement, callbacks: DragCallbacks): () => void {
  let start: { x: number; y: number; pointer: number } | undefined;
  let dragging = false;

  const down = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    start = { x: event.screenX, y: event.screenY, pointer: event.pointerId };
    dragging = false;
    element.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent): void => {
    if (!start || event.pointerId !== start.pointer) return;
    const dx = event.screenX - start.x;
    const dy = event.screenY - start.y;
    if (!dragging && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      dragging = true;
      callbacks.onDragStart();
    }
    if (dragging) callbacks.onDragMove(dx, dy);
  };
  const finish = (event: PointerEvent, completed: boolean): void => {
    if (!start || event.pointerId !== start.pointer) return;
    if (dragging) callbacks.onDragEnd();
    // Only a completed press-and-release is a click. A cancelled gesture (the OS took the
    // pointer away) must never start a conversation: that would open the microphone.
    else if (completed) callbacks.onClick();
    start = undefined;
    dragging = false;
  };
  const up = (event: PointerEvent): void => {
    finish(event, true);
  };
  const cancel = (event: PointerEvent): void => {
    finish(event, false);
  };

  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', cancel);
  return () => {
    element.removeEventListener('pointerdown', down);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', cancel);
  };
}
