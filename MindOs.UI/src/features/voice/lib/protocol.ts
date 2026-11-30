/**
 * The contract between the voice agent and this browser tab.
 *
 * The agent understands speech and decides what to do; every decision arrives
 * here as one RPC and is carried out by the same code a click or keystroke
 * runs. Validation, confirmations and permissions are therefore exactly those
 * of the UI, and a misbehaving model cannot reach past them.
 *
 * Transport: one LiveKit RPC method, {@link VOICE_RPC_METHOD}, from the agent
 * to this participant. The payload is a JSON {@link VoiceCommand}; the answer
 * a JSON {@link VoiceCommandResult}. The Python worker mirrors these shapes in
 * `MindOs.Voice/app/protocol.py` — change both together.
 */

/** The RPC method both sides register. */
export const VOICE_RPC_METHOD = 'mindos.command';

/** Roles the screen reader reports, named as a screen reader would. */
export type ScreenRole =
  'button' | 'link' | 'textbox' | 'combobox' | 'checkbox' | 'radio' | 'tab' | 'menuitem' | 'switch';

/** One control the agent can act on. */
export interface ScreenElement {
  /** Short handle, valid until the screen changes. Preferred over the name. */
  readonly ref: string;
  readonly role: ScreenRole;
  readonly name: string;
  readonly value?: string;
  readonly options?: readonly string[];
  readonly checked?: boolean;
  readonly disabled?: boolean;
  /** Deletes, discards, signs out or otherwise cannot be undone: needs a spoken yes. */
  readonly danger?: boolean;
  /** Voice may never type here (secrets, type-to-confirm boxes). */
  readonly manualOnly?: boolean;
}

/** An app action a mounted page offers, with the arguments it takes. */
export interface ScreenAction {
  readonly name: string;
  readonly description: string;
  /** Argument name → one-line description, so the model passes them correctly. */
  readonly params: Readonly<Record<string, string>>;
}

/** What the user is looking at right now. */
export interface ScreenSnapshot {
  readonly title: string;
  readonly path: string;
  /** Title of the open dialog; commands then apply inside it only. */
  readonly dialog?: string;
  readonly headings: readonly string[];
  /** Alerts and status messages currently shown. */
  readonly messages: readonly string[];
  /**
   * Plain-language state the mounted pages describe themselves, such as
   * "Mission 'Recon' is running, phase SCAN, 2 of 5 objectives done".
   * Grounds the agent in meaning rather than in a list of buttons.
   */
  readonly context: readonly string[];
  readonly elements: readonly ScreenElement[];
  /** True when more controls exist than were listed. */
  readonly truncated: boolean;
  readonly actions: readonly ScreenAction[];
}

/** A command from the agent. */
export type VoiceCommand =
  | { readonly kind: 'screen' }
  | { readonly kind: 'click'; readonly target: string; readonly confirmed?: boolean }
  | {
      readonly kind: 'fill';
      readonly target: string;
      readonly value: string;
      readonly submit?: boolean;
    }
  | { readonly kind: 'select'; readonly target: string; readonly option: string }
  | { readonly kind: 'check'; readonly target: string; readonly checked: boolean }
  | { readonly kind: 'key'; readonly key: 'Enter' | 'Escape' | 'Tab' }
  | { readonly kind: 'scroll'; readonly direction: 'up' | 'down' | 'top' | 'bottom' }
  | {
      readonly kind: 'action';
      readonly name: string;
      readonly args?: Readonly<Record<string, unknown>>;
      readonly confirmed?: boolean;
    }
  | { readonly kind: 'end'; readonly reason?: string };

/** The browser's answer, worded so the agent can say it or reason from it. */
export interface VoiceCommandResult {
  readonly ok: boolean;
  readonly message: string;
  /** The screen after the command, so the agent sees what changed without asking. */
  readonly screen?: ScreenSnapshot;
  /** Set when a risky step was asked for without `confirmed`: ask, then repeat with it. */
  readonly needsConfirmation?: string;
  /** Extra data an app action returns. */
  readonly data?: unknown;
}

/*
  Runtime validation of what arrives over RPC.

  The payload crosses a process and language boundary, so the static type above
  is a promise the sender may not keep — a renamed field, a new kind the worker
  ships before the client does, or a malformed call. Each command is checked
  field by field and anything unexpected is refused, rather than cast and
  allowed to reach the DOM half-understood.

  Deliberately free of imports so the contract test can run this file directly
  under Node's type stripping (scripts/check-voice-contract.ts).
*/

type Fields = Readonly<Record<string, unknown>>;

const KEYS = new Set(['Enter', 'Escape', 'Tab']);
const DIRECTIONS = new Set(['up', 'down', 'top', 'bottom']);

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const isOptionalFlag = (value: unknown): boolean =>
  value === undefined || typeof value === 'boolean';

/** True when the object has no field outside `allowed`. */
function only(fields: Fields, allowed: readonly string[]): boolean {
  return Object.keys(fields).every((key) => key === 'kind' || allowed.includes(key));
}

/**
 * Parses an RPC payload into a command, or explains why it cannot.
 *
 * @returns The command, or a sentence the agent can act on.
 */
export function parseVoiceCommand(raw: unknown): VoiceCommand | { readonly error: string } {
  if (!isObject(raw) || typeof raw.kind !== 'string') {
    return { error: 'The command must be an object with a "kind".' };
  }

  const fields = raw;
  const valid = ((): boolean => {
    switch (fields.kind) {
      case 'screen':
        return only(fields, []);
      case 'click':
        return (
          only(fields, ['target', 'confirmed']) &&
          isText(fields.target) &&
          isOptionalFlag(fields.confirmed)
        );
      case 'fill':
        return (
          only(fields, ['target', 'value', 'submit']) &&
          isText(fields.target) &&
          typeof fields.value === 'string' &&
          isOptionalFlag(fields.submit)
        );
      case 'select':
        return (
          only(fields, ['target', 'option']) && isText(fields.target) && isText(fields.option)
        );
      case 'check':
        return (
          only(fields, ['target', 'checked']) &&
          isText(fields.target) &&
          typeof fields.checked === 'boolean'
        );
      case 'key':
        return only(fields, ['key']) && KEYS.has(fields.key as string);
      case 'scroll':
        return only(fields, ['direction']) && DIRECTIONS.has(fields.direction as string);
      case 'action':
        return (
          only(fields, ['name', 'args', 'confirmed']) &&
          isText(fields.name) &&
          (fields.args === undefined || isObject(fields.args)) &&
          isOptionalFlag(fields.confirmed)
        );
      case 'end':
        return (
          only(fields, ['reason']) &&
          (fields.reason === undefined || typeof fields.reason === 'string')
        );
      default:
        return false;
    }
  })();

  // The checks above establish exactly the shape of the matching union member.
  return valid
    ? (fields as unknown as VoiceCommand)
    : { error: `The "${String(fields.kind)}" command is malformed or unknown.` };
}

/** What LiveKit Agents reports the agent is doing, on the `lk.agent.state` attribute. */
export type AgentState = 'connecting' | 'initializing' | 'listening' | 'thinking' | 'speaking';
