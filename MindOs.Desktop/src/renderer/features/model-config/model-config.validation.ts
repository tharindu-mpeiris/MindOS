/**
 * Key format checks, the same rule the backend applies, run as the user types so a key pasted
 * into the wrong provider is caught before any network call.
 */

/** A provider in the AI settings. */
export type Provider = 'gemini' | 'anthropic';

const PREFIXES: Readonly<Record<Provider, string>> = { gemini: 'AIza', anthropic: 'sk-ant-' };

/**
 * Whether a typed key could belong to a provider.
 *
 * @param provider - The chosen provider.
 * @param key - The typed key; an empty key is valid (it keeps the stored one).
 * @returns `true` if the format fits or nothing was typed.
 */
export function keyLooksValid(provider: Provider, key: string): boolean {
  return key === '' || (key.startsWith(PREFIXES[provider]) && key.length >= 20 && key.length <= 512);
}
