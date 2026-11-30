/**
 * Wake-phrase detection for ambient listening.
 *
 * The agent transcribes continuously but must stay inactive until it is
 * addressed. Everything here is pure and runs on the transcript in the
 * browser — audio never leaves the device, and speech that does not contain a
 * wake phrase is discarded without being sent anywhere.
 *
 * The hard part is not the grammar, it is the name. "MINDOS" is an invented
 * word, so speech-to-text almost never returns it verbatim: it guesses at real
 * words that sound similar. Matching only the exact spelling would mean the
 * feature effectively never fires, so the variants below are load-bearing
 * rather than defensive padding.
 */

/**
 * How speech-to-text actually renders "MINDOS".
 *
 * Kept as a list of alternatives rather than a fuzzy distance check: fuzzy
 * matching on a 6-letter word pulls in far too much ordinary speech ("mind us",
 * "minus", "windows" are all within edit distance 2 of each other), and a wake
 * word that fires on unrelated conversation is worse than one that occasionally
 * has to be repeated.
 */
const NAME_VARIANTS = [
  'mindos',
  'mind os',
  'mind-os',
  'mind o s',
  'mindoss',
  'mindus',
  'mind us',
  'mindows',
  'myndos',
  'mindo',
  "mindo's",
  'mind oss',
];

/** Optional greeting before the name. */
const PREFIXES = ['hi', 'hey', 'hello', 'ok', 'okay', 'yo', 'hai'];

export interface WakeResult {
  /** True when the utterance addressed the agent. */
  awake: boolean;
  /**
   * What was said after the wake phrase, trimmed. Empty when the user said
   * only the wake phrase — that arms the agent for the next utterance rather
   * than sending an empty command.
   */
  command: string;
}

const NOT_AWAKE: WakeResult = { awake: false, command: '' };

/**
 * Normalise for matching: lowercase, strip punctuation, collapse whitespace.
 * Punctuation matters because speech-to-text inserts commas and full stops
 * ("Hey, MINDOS.") that would otherwise break a literal comparison.
 */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build the matcher once at module load rather than per utterance — this runs
 * on every interim speech result, which can be several times a second.
 *
 * Anchored at the start: the agent responds to being addressed, not to being
 * mentioned. "I was telling Bob about MINDOS yesterday" must not wake it.
 */
const WAKE_PATTERN = (() => {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  const names = NAME_VARIANTS.map(escape).join('|');
  const prefixes = PREFIXES.map(escape).join('|');
  return new RegExp(`^(?:(?:${prefixes})\\s+)?(?:${names})\\b`, 'i');
})();

/**
 * Decide whether an utterance addresses the agent, and extract the command.
 *
 * "MINDOS open MCP configuration" → `{ awake: true, command: 'open MCP configuration' }`
 * "Hi MINDOS"                     → `{ awake: true, command: '' }` (arms for the next turn)
 * "what time is the meeting"      → `{ awake: false, command: '' }`
 */
export function parseWakePhrase(transcript: string): WakeResult {
  const normalized = normalize(transcript);
  if (!normalized) return NOT_AWAKE;

  const match = WAKE_PATTERN.exec(normalized);
  if (!match) return NOT_AWAKE;

  // Drop a leading filler comma/word left over after the wake phrase, so
  // "MINDOS, please open settings" yields "please open settings" rather than
  // ", please open settings".
  const command = normalized.slice(match[0].length).replace(/^[\s,]+/, '').trim();

  return { awake: true, command };
}

/** True when the text is a wake phrase and nothing else. */
export function isBareWakePhrase(transcript: string): boolean {
  const { awake, command } = parseWakePhrase(transcript);
  return awake && command.length === 0;
}
