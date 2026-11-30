/**
 * What mounted pages offer to voice: app actions and plain-language context.
 *
 * Most voice commands work on any screen by clicking and typing like a person.
 * An app action is for an operation a page can do better in one typed step —
 * "mark the second objective done" resolved by label against live data rather
 * than by hunting for the right checkbox. Context is how a page tells the
 * agent what it is showing, in words, so the agent reasons about meaning
 * rather than about a list of buttons.
 *
 * Both live in module-level maps rather than React context because the
 * consumer is the RPC handler, which runs outside the React tree.
 */

/** What an action reports back; `message` is what the agent tells the user. */
export interface VoiceActionResult {
  readonly ok: boolean;
  readonly message: string;
  readonly data?: unknown;
}

/** An operation a page offers to voice. */
export interface VoiceAction {
  /** Dotted name the agent calls, such as `mission.advance`. */
  readonly name: string;
  /** One sentence for the model: what it does and when to use it. */
  readonly description: string;
  /** Argument name → one-line description. Omit when the action takes none. */
  readonly params?: Readonly<Record<string, string>>;
  /**
   * When set, the action cannot be undone and the agent must hear a spoken yes
   * first. The text is the question it asks, such as "Sign out now?".
   */
  readonly confirm?: string;
  run(args: Readonly<Record<string, unknown>>): Promise<VoiceActionResult>;
}

const actions = new Map<string, VoiceAction>();
const contexts = new Map<string, string>();

/** Offers an action until the returned function is called. A later registration of the same name wins. */
export function registerVoiceAction(action: VoiceAction): () => void {
  actions.set(action.name, action);

  return () => {
    // Only remove our own registration: a page that remounted may already
    // have replaced it, and deleting that would hide a live action.
    if (actions.get(action.name) === action) {
      actions.delete(action.name);
    }
  };
}

/** The actions offered right now. */
export function listVoiceActions(): readonly VoiceAction[] {
  return [...actions.values()];
}

/** The action with this name, if a mounted page offers it. */
export function findVoiceAction(name: string): VoiceAction | undefined {
  return actions.get(name);
}

/** Publishes a line of context under a key until the returned function is called. */
export function registerVoiceContext(key: string, text: string): () => void {
  contexts.set(key, text);

  return () => {
    if (contexts.get(key) === text) {
      contexts.delete(key);
    }
  };
}

/** Every line of context mounted pages currently publish. */
export function listVoiceContext(): readonly string[] {
  return [...contexts.values()];
}
