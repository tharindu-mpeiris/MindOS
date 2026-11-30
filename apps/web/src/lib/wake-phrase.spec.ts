import { isBareWakePhrase, parseWakePhrase } from './wake-phrase';

describe('parseWakePhrase', () => {
  describe('does not wake', () => {
    // The most important property in this file. Ambient listening means the
    // microphone hears ordinary conversation; anything that is not addressed to
    // the agent must be discarded rather than sent to a model.
    it.each([
      'what time is the meeting',
      'can you pass me the salt',
      'open MCP configuration',
      'the settings are over there',
      '',
      '   ',
    ])('ignores %p', (text) => {
      expect(parseWakePhrase(text)).toEqual({ awake: false, command: '' });
    });

    it('ignores the name mid-sentence — mention is not address', () => {
      // Anchored matching. Someone talking *about* MINDOS should not trigger it.
      expect(parseWakePhrase('I was telling Bob about MINDOS yesterday').awake).toBe(
        false,
      );
      expect(parseWakePhrase('so I opened MINDOS and it worked').awake).toBe(false);
    });

    it('does not fire on a merely similar word', () => {
      expect(parseWakePhrase('minus one is fine').awake).toBe(false);
      expect(parseWakePhrase('windows needs updating').awake).toBe(false);
    });
  });

  describe('wakes', () => {
    it.each(['hi', 'hey', 'hello', 'ok', 'okay', 'yo'])(
      'accepts the %s prefix',
      (prefix) => {
        expect(parseWakePhrase(`${prefix} MINDOS`).awake).toBe(true);
      },
    );

    it('accepts the bare name', () => {
      expect(parseWakePhrase('MINDOS').awake).toBe(true);
    });

    it.each([
      'mindos',
      'mind os',
      'mind-os',
      'mindoss',
      'mindus',
      'mind us',
      'mindows',
      'myndos',
    ])('tolerates %p, which is how speech-to-text mangles the name', (variant) => {
      expect(parseWakePhrase(variant).awake).toBe(true);
    });

    it('is case-insensitive and survives punctuation', () => {
      // Speech-to-text inserts commas and full stops of its own.
      expect(parseWakePhrase('Hey, MINDOS.').awake).toBe(true);
      expect(parseWakePhrase('HI MINDOS!').awake).toBe(true);
    });
  });

  describe('command extraction', () => {
    it('returns what follows the wake phrase', () => {
      expect(parseWakePhrase('MINDOS open MCP configuration')).toEqual({
        awake: true,
        command: 'open mcp configuration',
      });
    });

    it('handles a greeting prefix as well', () => {
      expect(parseWakePhrase('hey MINDOS what is on my calendar').command).toBe(
        'what is on my calendar',
      );
    });

    it('strips the comma speech-to-text leaves after the name', () => {
      expect(parseWakePhrase('MINDOS, please open settings').command).toBe(
        'please open settings',
      );
    });

    it('returns an empty command for a bare wake phrase', () => {
      // Empty rather than the wake phrase itself: sending "hi mindos" to the
      // model as a command would produce a reply to nothing.
      expect(parseWakePhrase('Hi MINDOS').command).toBe('');
    });
  });
});

describe('isBareWakePhrase', () => {
  it('is true only when nothing followed the wake phrase', () => {
    expect(isBareWakePhrase('MINDOS')).toBe(true);
    expect(isBareWakePhrase('hey mindos')).toBe(true);
    expect(isBareWakePhrase('MINDOS open settings')).toBe(false);
    expect(isBareWakePhrase('what time is it')).toBe(false);
  });
});
