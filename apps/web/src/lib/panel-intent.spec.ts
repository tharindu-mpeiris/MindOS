import { SETTINGS_PANELS } from '@mindos/shared';
import { matchSettingsPanel } from './panel-intent';

describe('matchSettingsPanel', () => {
  it('resolves the phrasing from the original request', () => {
    expect(matchSettingsPanel('open MCP configuration')).toBe('mcp');
  });

  it('resolves every alias in the catalogue', () => {
    // Guards the contract between the catalogue and the matcher: adding an
    // alias that the matcher cannot reach would silently push that phrasing
    // onto the model instead of handling it for free.
    for (const panel of SETTINGS_PANELS) {
      for (const alias of panel.aliases) {
        expect(matchSettingsPanel(`open ${alias}`)).toBe(panel.id);
      }
    }
  });

  it.each([
    ['show me the keyboard shortcuts', 'shortcuts'],
    ['take me to appearance', 'appearance'],
    ['bring up graph settings', 'graph'],
    ['change the theme', 'appearance'],
    ['manage mcp servers', 'mcp'],
  ])('matches %p', (command, expected) => {
    expect(matchSettingsPanel(command)).toBe(expected);
  });

  it('prefers the longest alias when several could match', () => {
    // "mcp settings" and "mcp" both apply; the specific one must win, and both
    // happen to be the same panel here — the ordering is what stops a future
    // shorter alias on another panel from shadowing a longer one.
    expect(matchSettingsPanel('open mcp settings')).toBe('mcp');
  });

  describe('returns null so the model fallback runs', () => {
    it('when no panel is named', () => {
      expect(matchSettingsPanel('open the pod bay doors')).toBeNull();
    });

    it('for a paraphrase outside the alias list', () => {
      // This is exactly the case the Gemini tool exists to handle.
      expect(matchSettingsPanel('I want to tweak how the agent thinks')).toBeNull();
    });

    it('when there is no opening verb', () => {
      // A panel mentioned in passing must not yank a dialog open.
      expect(matchSettingsPanel('the mcp servers keep failing')).toBeNull();
      expect(matchSettingsPanel('appearance matters a lot')).toBeNull();
    });

    it('for empty input', () => {
      expect(matchSettingsPanel('')).toBeNull();
      expect(matchSettingsPanel('   ')).toBeNull();
    });
  });

  it('does not match an alias embedded in a longer word', () => {
    expect(matchSettingsPanel('open the paragraph editor')).toBeNull();
  });
});
