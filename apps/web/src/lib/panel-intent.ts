import {
  SETTINGS_PANELS,
  type SettingsPanelId,
} from '@mindos/shared';

/**
 * Local intent matching for settings commands.
 *
 * The first half of a two-stage resolver. Anything matched here opens instantly
 * and costs nothing; anything missed falls through to the `open_settings_panel`
 * tool, where Gemini interprets the phrasing. That split matters on a free tier
 * that allows 8 requests a minute — "open MCP configuration" should not have to
 * spend one of them.
 *
 * Both stages read the same `SETTINGS_PANELS` catalogue in `@mindos/shared`, so
 * there is one definition of which panels exist and what they are called.
 */

/** Verbs that indicate the user wants a screen opened rather than discussed. */
const OPEN_VERBS = [
  'open',
  'show',
  'go to',
  'take me to',
  'launch',
  'display',
  'bring up',
  'configure',
  'edit',
  'change',
  'set up',
  'setup',
  'manage',
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolve a spoken command to a settings panel, or null when unsure.
 *
 * Returning null is a normal outcome, not a failure — it is the signal to let
 * the model try. So this is deliberately conservative: it requires both an
 * opening verb and a known alias, rather than firing on a bare noun. Without
 * the verb requirement, "the MCP servers keep failing" would yank a dialog open
 * mid-sentence.
 */
export function matchSettingsPanel(command: string): SettingsPanelId | null {
  const text = normalize(command);
  if (!text) return null;

  const hasVerb = OPEN_VERBS.some(
    (verb) => text.startsWith(`${verb} `) || text.includes(` ${verb} `),
  );
  if (!hasVerb) return null;

  // Longest alias first, so "mcp settings" is not shadowed by "mcp".
  const candidates = SETTINGS_PANELS.flatMap((panel) =>
    panel.aliases.map((alias) => ({ id: panel.id, alias })),
  ).sort((a, b) => b.alias.length - a.alias.length);

  for (const { id, alias } of candidates) {
    // Word-boundary rather than substring: "graph" must not match inside
    // "paragraph", and "theme" must not match inside "themes of the report".
    if (new RegExp(`\\b${escapeRegExp(alias)}\\b`).test(text)) {
      return id;
    }
  }
  return null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
