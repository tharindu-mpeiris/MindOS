/**
 * The RPC contract with the voice agent, and the catalogue of robot actions.
 *
 * Mirrors `mindos/modules/voice/agent/protocol.py`. The single source of truth is
 * `contracts/desktop-protocol.json`: both sides test against it, so a renamed field fails a test
 * rather than a live conversation. Each side validates what it receives; this module validates
 * every command before the robot acts on it.
 */
// zod/mini: the tree-shakable build. This module ships in the robot renderer's first load.
import * as z from 'zod/mini';

/** RPC method names. */
export const RPC = {
  /** Agent → desktop: run a command and answer. */
  command: 'mindos.command',
  /** Desktop → agent: something changed (the user signed in or out). */
  event: 'mindos.event',
} as const;

/** Every robot action. */
export const ACTION_NAMES = [
  'open_sign_in',
  'hide_robot',
  'move_robot',
  'do_activity',
  'end',
  'open_ai_settings',
  'sign_out',
] as const;

/** One robot action. */
export type ActionName = (typeof ACTION_NAMES)[number];

/** Whether an action needs sign-in, and the reason the robot gives when it does. */
export interface ActionPolicy {
  readonly access: 'open' | 'signedIn';
  readonly reason?: string;
}

/**
 * The action catalogue: every robot action and whether it needs sign-in.
 *
 * Voice, the right-click menu and the keyboard all go through the access gate with this one
 * list, so a new setting is one line here (and in the contract file and its Python mirror).
 */
export const ACTIONS = {
  open_sign_in: { access: 'open' },
  hide_robot: { access: 'open' },
  move_robot: { access: 'open' },
  do_activity: { access: 'open' },
  end: { access: 'open' },
  open_ai_settings: { access: 'signedIn', reason: 'change AI settings' },
  sign_out: { access: 'signedIn', reason: 'sign out' },
} as const satisfies Record<ActionName, ActionPolicy>;

/** Screen corners the robot can move to. */
export const CORNERS = ['top_left', 'top_right', 'bottom_left', 'bottom_right'] as const;
/** One screen corner. */
export type Corner = (typeof CORNERS)[number];

/** Named places the robot can walk to. `cursor` is beside the mouse pointer. */
export const PLACES = [...CORNERS, 'top', 'bottom', 'left', 'right', 'center', 'cursor'] as const;
/** One named place. */
export type Place = (typeof PLACES)[number];

/** Directions for a short walk from where the robot stands. */
export const DIRECTIONS = ['left', 'right', 'up', 'down'] as const;
/** One direction. */
export type Direction = (typeof DIRECTIONS)[number];

/** Everything the robot can act out with its body. */
export const ACTIVITIES = [
  'dance', 'sing', 'jump', 'roll', 'sleep', 'wave', 'bow', 'clap',
  'cheer', 'laugh', 'cry', 'exercise', 'stretch', 'spin', 'sit', 'run',
  'swim', 'box', 'yoga', 'meditate', 'eat', 'drink', 'read', 'work',
  'play_guitar',
] as const;
/** One activity. */
export type Activity = (typeof ACTIVITIES)[number];

/** Where to walk: a named place, a short way in a direction, or a point in percent of the screen. */
export interface MoveTarget {
  readonly place?: Place | undefined;
  readonly direction?: Direction | undefined;
  /** 0 is the left edge, 100 the right. */
  readonly x?: number | undefined;
  /** 0 is the top edge, 100 the bottom. */
  readonly y?: number | undefined;
}

const percent = z.number().check(z.minimum(0), z.maximum(100));

const actionArgs = z.strictObject({
  resume: z.optional(z.enum(ACTION_NAMES)),
  // `corner` is what agents sent before `place` existed; still understood.
  corner: z.optional(z.enum(CORNERS)),
  place: z.optional(z.enum(PLACES)),
  direction: z.optional(z.enum(DIRECTIONS)),
  x: z.optional(percent),
  y: z.optional(percent),
  // `stop` ends whatever it's doing.
  activity: z.optional(z.enum([...ACTIVITIES, 'stop'])),
  confirmed: z.optional(z.boolean()),
  reason: z.optional(z.string().check(z.maxLength(64))),
});

const command = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('state') }),
  z.strictObject({
    kind: z.literal('action'),
    name: z.enum(ACTION_NAMES),
    args: z.optional(actionArgs),
  }),
]);

/** A command from the agent. */
export type DesktopCommand = z.infer<typeof command>;
/** An action command from the agent. */
export type ActionCommand = Extract<DesktopCommand, { kind: 'action' }>;

/** The answer the desktop sends back. */
export interface CommandResult {
  readonly ok: boolean;
  readonly message: string;
  readonly status?: 'done' | 'sign_in_required' | 'cancelled';
  readonly reason?: string;
  readonly state?: { readonly signedIn: boolean; readonly userName?: string };
}

/** The user signed in or out mid-conversation. */
export interface AuthChangedEvent {
  readonly kind: 'auth_changed';
  readonly signedIn: boolean;
  readonly userName?: string;
}

const result = z.object({
  ok: z.boolean(),
  message: z.string(),
  status: z.optional(z.enum(['done', 'sign_in_required', 'cancelled'])),
  reason: z.optional(z.string()),
  state: z.optional(z.object({ signedIn: z.boolean(), userName: z.optional(z.string()) })),
});

const event = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('auth_changed'), signedIn: z.boolean(), userName: z.optional(z.string()) }),
]);

/**
 * Validate a command from the agent.
 *
 * @param payload - The parsed RPC payload.
 * @returns The command, or a readable error the agent can say.
 */
export function parseCommand(payload: unknown): DesktopCommand | { error: string } {
  const parsed = command.safeParse(payload);
  return parsed.success ? parsed.data : { error: 'The robot app did not understand that command.' };
}

/** Validators for the contract test (results and events are produced here, validated there). */
export const schemas = { command, result, event } as const;
