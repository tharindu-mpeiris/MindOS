import { describe, expect, it, vi } from 'vitest';
import { attachDrag } from '../../src/renderer/features/robot/drag-controller';

function pointer(type: string, x: number, y: number): PointerEvent {
  const event = new MouseEvent(type, { button: 0, screenX: x, screenY: y, bubbles: true }) as unknown as PointerEvent;
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event;
}

function setup() {
  const element = document.createElement('div');
  element.setPointerCapture = () => undefined;
  const callbacks = { onClick: vi.fn(), onDragStart: vi.fn(), onDragMove: vi.fn(), onDragEnd: vi.fn() };
  attachDrag(element, callbacks);
  return { element, callbacks };
}

describe('drag controller', () => {
  it('treats a short press-and-release as a click', () => {
    const { element, callbacks } = setup();
    element.dispatchEvent(pointer('pointerdown', 100, 100));
    element.dispatchEvent(pointer('pointerup', 102, 101));
    expect(callbacks.onClick).toHaveBeenCalledOnce();
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
  });

  it('treats movement past the threshold as a drag, not a click', () => {
    const { element, callbacks } = setup();
    element.dispatchEvent(pointer('pointerdown', 100, 100));
    element.dispatchEvent(pointer('pointermove', 140, 90));
    element.dispatchEvent(pointer('pointerup', 140, 90));
    expect(callbacks.onDragMove).toHaveBeenCalledWith(40, -10);
    expect(callbacks.onDragEnd).toHaveBeenCalledOnce();
    expect(callbacks.onClick).not.toHaveBeenCalled();
  });

  it('never clicks on a cancelled gesture (that would open the microphone)', () => {
    const { element, callbacks } = setup();
    element.dispatchEvent(pointer('pointerdown', 100, 100));
    element.dispatchEvent(pointer('pointercancel', 100, 100));
    expect(callbacks.onClick).not.toHaveBeenCalled();
  });

  it('ignores a release without a press', () => {
    const { element, callbacks } = setup();
    element.dispatchEvent(pointer('pointerup', 100, 100));
    expect(callbacks.onClick).not.toHaveBeenCalled();
  });
});
