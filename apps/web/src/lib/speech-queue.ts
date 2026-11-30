/**
 * Sentence-at-a-time speech queue for streamed replies.
 *
 * The reason this exists rather than a single `speak(fullReply)` call: Gemini
 * streams, and waiting for the last token before saying the first word throws
 * away the entire latency benefit of streaming. On a four-sentence reply that
 * is several seconds of silence the user reads as the assistant being stuck.
 *
 * So text is spoken as soon as a sentence boundary arrives, and the remainder
 * is flushed when the stream ends. `SpeechSynthesis` already queues utterances
 * internally, so consecutive sentences play back-to-back without a gap.
 *
 * Framework-agnostic and side-effect-free until `push` is called, so the
 * chunking rules are unit-testable without a browser.
 */

/**
 * Shortest fragment worth speaking on its own.
 *
 * Below this, sentence-splitting produces staccato output ("Yes." "Sure.")
 * that sounds worse than waiting for more text.
 */
const MIN_CHUNK_CHARS = 24;

/**
 * Force a flush past this length even without punctuation.
 *
 * A model that emits a long clause with no terminator would otherwise buffer
 * to the end of the stream, silently reverting to the behaviour this exists to
 * avoid.
 */
const MAX_BUFFER_CHARS = 220;

/**
 * A sentence terminator followed by whitespace.
 *
 * The lookbehind is what stops "3.5" or "e.g. this" from being split — both
 * are common in spoken answers and both sound broken when cut.
 */
const SENTENCE_BOUNDARY = /(?<=[.!?…])\s+(?=[A-Z0-9"'(\[])/;

export interface SpeechSink {
  speak(text: string): void;
  cancel(): void;
}

/**
 * Split a buffer into complete sentences plus an unterminated remainder.
 *
 * Exported for tests — the boundary rules are the part most likely to be
 * subtly wrong, and they are pure.
 */
export function splitSentences(buffer: string): {
  ready: string[];
  rest: string;
} {
  const parts = buffer.split(SENTENCE_BOUNDARY);
  if (parts.length <= 1) {
    return buffer.length >= MAX_BUFFER_CHARS
      ? { ready: [buffer.trim()], rest: '' }
      : { ready: [], rest: buffer };
  }

  const rest = parts.pop() ?? '';
  const ready: string[] = [];
  let pending = '';

  for (const part of parts) {
    pending = pending ? `${pending} ${part}` : part;
    // Accumulate short fragments so "Yes." rides along with what follows.
    if (pending.trim().length >= MIN_CHUNK_CHARS) {
      ready.push(pending.trim());
      pending = '';
    }
  }

  return { ready, rest: pending ? `${pending} ${rest}` : rest };
}

export class SpeechQueue {
  private buffer = '';
  private spokeAnything = false;

  constructor(private readonly sink: SpeechSink) {}

  /** Whether anything has been spoken since the last reset. */
  get hasSpoken(): boolean {
    return this.spokeAnything;
  }

  /** Feed a streamed token; speaks whatever completes a sentence. */
  push(token: string): void {
    this.buffer += token;
    const { ready, rest } = splitSentences(this.buffer);
    this.buffer = rest;
    for (const sentence of ready) this.emit(sentence);
  }

  /** Speak whatever is left. Call when the stream ends. */
  flush(): void {
    const remainder = this.buffer.trim();
    this.buffer = '';
    if (remainder) this.emit(remainder);
  }

  /**
   * Speak a complete reply that never streamed.
   *
   * The greeting and any non-streamed path go through here. It is a no-op once
   * streaming has spoken, which is what stops a reply being said twice when
   * both tokens and a final payload arrive.
   */
  speakWhole(text: string): void {
    if (this.spokeAnything) return;
    const trimmed = text.trim();
    if (trimmed) this.emit(trimmed);
  }

  /** Barge-in: stop playback and drop anything buffered. */
  cancel(): void {
    this.buffer = '';
    this.sink.cancel();
  }

  /** Ready the queue for a new turn. Does not stop current playback. */
  reset(): void {
    this.buffer = '';
    this.spokeAnything = false;
  }

  private emit(text: string): void {
    this.spokeAnything = true;
    this.sink.speak(text);
  }
}
