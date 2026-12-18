/**
 * The robot's reactive state: where it is in its state machine, and what its bubble says.
 */
import { signal } from '@preact/signals-core';
import type { Activity } from '../../../shared/desktop-protocol';
import type { RobotWalk } from '../../../shared/ipc-contract';
import { type RobotEvent, type RobotState, transition } from './robot-machine';

/** A choice the bubble offers (Yes / Not now). */
export interface BubbleChoice {
  readonly id: string;
  readonly label: string;
}

/** What the speech bubble shows, or `null` when it's hidden. */
export interface Bubble {
  readonly text: string;
  readonly choices?: readonly BubbleChoice[];
  /** Keep it open until a choice is made (no auto-hide). */
  readonly sticky?: boolean;
}

/** The robot's state; change it only through {@link dispatch}. */
export const robotState = signal<RobotState>('idle');

/** How the robot is walking, or `null` while it stands. */
export const robotWalk = signal<RobotWalk | null>(null);

/** What the robot was last asked to act out. A new object each time, so asking twice does it twice. */
export const robotActivity = signal<{ readonly name: Activity } | null>(null);

/** The bubble's content. */
export const bubble = signal<Bubble | null>(null);

/**
 * Feed an event to the state machine.
 *
 * @param event - What happened.
 * @returns The new state.
 */
export function dispatch(event: RobotEvent): RobotState {
  robotState.value = transition(robotState.value, event);
  return robotState.value;
}

/** Show a bubble line. */
export function say(text: string, options: Omit<Bubble, 'text'> = {}): void {
  bubble.value = { text, ...options };
}

/** Hide the bubble. */
export function hush(): void {
  bubble.value = null;
}
