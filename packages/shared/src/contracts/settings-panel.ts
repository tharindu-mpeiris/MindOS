/**
 * The catalogue of configuration surfaces the agent can open.
 *
 * This exists to keep a hybrid intent resolver from drifting. Spoken requests
 * are matched two ways — locally in the browser against `aliases` (instant, no
 * model call), and by Gemini through the `open_settings_panel` tool when the
 * local match misses. Both read this list: the browser matches its aliases, and
 * the tool's parameter enum and description are generated from it. Adding a
 * panel here surfaces it to both resolvers with no other edit.
 *
 * `id` intentionally matches the `ConfigPanel` union in the web app's
 * `use-workspace` hook, so an action arriving over the socket can be handed
 * straight to `openPanel` without a translation table in between.
 */

export interface SettingsPanelSpec {
  id: string;
  /** Human name, used in confirmations and read back to the user. */
  label: string;
  /** Prompt text — the model reads this to choose between panels. */
  description: string;
  /**
   * Phrasings the local matcher accepts, lowercase.
   *
   * Worth being generous: a miss here is not a failure, it just falls through
   * to the model, which costs a request on a tier that allows few of them.
   */
  aliases: string[];
}

export const SETTINGS_PANELS = [
  {
    id: 'mcp',
    label: 'MCP Configuration',
    description:
      'Model Context Protocol servers: add, edit, enable, or test the external tool servers the agent can call.',
    aliases: [
      'mcp',
      'mcp config',
      'mcp configuration',
      'mcp settings',
      'mcp server',
      'mcp servers',
      'model context protocol',
      'tool server',
      'tool servers',
      'configure tools',
      'tool configuration',
    ],
  },
  {
    id: 'agent',
    label: 'Agent Settings',
    description:
      "The assistant's own configuration: system prompt, model, and whether retrieval is on by default.",
    aliases: [
      'agent settings',
      'agent config',
      'agent configuration',
      'assistant settings',
      'system prompt',
      'model settings',
    ],
  },
  {
    id: 'graph',
    label: 'Graph Settings',
    description:
      'Knowledge graph canvas: force simulation strength, link distance, labels, and grid.',
    aliases: [
      'graph settings',
      'graph config',
      'graph configuration',
      'knowledge graph settings',
      'canvas settings',
      'simulation settings',
    ],
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description:
      'Visual theme: accent colour and how opaque frosted surfaces are.',
    aliases: [
      'appearance',
      'appearance settings',
      'theme',
      'theme settings',
      'accent',
      'accent colour',
      'accent color',
      'colours',
      'colors',
    ],
  },
  {
    id: 'shortcuts',
    label: 'Keyboard Shortcuts',
    description: 'The list of keyboard shortcuts.',
    aliases: [
      'shortcuts',
      'keyboard shortcuts',
      'key bindings',
      'keybindings',
      'hotkeys',
    ],
  },
] as const satisfies readonly SettingsPanelSpec[];

export type SettingsPanelId = (typeof SETTINGS_PANELS)[number]['id'];

export const SETTINGS_PANEL_IDS: readonly SettingsPanelId[] =
  SETTINGS_PANELS.map((panel) => panel.id);

export function settingsPanelLabel(id: SettingsPanelId): string {
  return SETTINGS_PANELS.find((panel) => panel.id === id)?.label ?? id;
}

export function isSettingsPanelId(value: unknown): value is SettingsPanelId {
  return (
    typeof value === 'string' &&
    SETTINGS_PANEL_IDS.includes(value as SettingsPanelId)
  );
}

/**
 * An instruction for the client to change what is on screen.
 *
 * Unlike every other tool result this carries no server-side effect — it is
 * only meaningful to a browser — so it travels as its own socket event rather
 * than as text the model narrates back.
 */
export type UiAction =
  | { type: 'open_panel'; panel: SettingsPanelId }
  | { type: 'close_panel' };
