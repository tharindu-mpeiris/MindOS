import { SpeechQueue, splitSentences, type SpeechSink } from './speech-queue';

function recorder(): SpeechSink & { spoken: string[]; cancelled: number } {
  const spoken: string[] = [];
  return {
    spoken,
    cancelled: 0,
    speak(text) {
      spoken.push(text);
    },
    cancel() {
      this.cancelled++;
    },
  };
}

describe('splitSentences', () => {
  it('holds text with no terminator', () => {
    expect(splitSentences('I was thinking about')).toEqual({
      ready: [],
      rest: 'I was thinking about',
    });
  });

  it('releases a completed sentence and keeps the remainder', () => {
    const { ready, rest } = splitSentences(
      'Your meeting moved to Thursday afternoon. I also noticed',
    );
    expect(ready).toEqual(['Your meeting moved to Thursday afternoon.']);
    expect(rest).toBe('I also noticed');
  });

  it('does not split a decimal', () => {
    // "3.5" would otherwise be spoken as two fragments.
    const { ready } = splitSentences('The build takes 3.5 minutes to finish');
    expect(ready).toEqual([]);
  });

  it('merges a short fragment into the next sentence', () => {
    // "Yes." alone is staccato; it should ride along with what follows.
    const { ready } = splitSentences(
      'Yes. That deployment finished about ten minutes ago. And',
    );
    expect(ready).toEqual([
      'Yes. That deployment finished about ten minutes ago.',
    ]);
  });

  it('force-flushes an over-long clause with no terminator', () => {
    // Otherwise a model that never punctuates buffers to the end of the
    // stream, silently reverting to speak-at-the-end.
    const long = 'a'.repeat(250);
    expect(splitSentences(long).ready).toEqual([long]);
  });
});

describe('SpeechQueue', () => {
  it('speaks each sentence as the stream produces it', () => {
    const sink = recorder();
    const queue = new SpeechQueue(sink);

    for (const token of [
      'Your standup ',
      'is at nine tomorrow. ',
      'I moved the design review ',
      'to Friday.',
    ]) {
      queue.push(token);
    }

    // First sentence spoken before the stream ended — the whole point.
    expect(sink.spoken).toEqual(['Your standup is at nine tomorrow.']);

    queue.flush();
    expect(sink.spoken).toEqual([
      'Your standup is at nine tomorrow.',
      'I moved the design review to Friday.',
    ]);
  });

  it('does not repeat a reply that already streamed', () => {
    const sink = recorder();
    const queue = new SpeechQueue(sink);

    queue.push('All three services are healthy right now.');
    queue.flush();
    queue.speakWhole('All three services are healthy right now.');

    expect(sink.spoken).toHaveLength(1);
  });

  it('speaks a reply that never streamed', () => {
    const sink = recorder();
    const queue = new SpeechQueue(sink);

    // The greeting arrives as a whole payload with no preceding tokens.
    queue.speakWhole("Welcome back! I'm MINDOS. How can I help you today?");

    expect(sink.spoken).toEqual([
      "Welcome back! I'm MINDOS. How can I help you today?",
    ]);
  });

  it('drops buffered text on barge-in', () => {
    const sink = recorder();
    const queue = new SpeechQueue(sink);

    queue.push('Let me look that up for');
    queue.cancel();
    queue.flush();

    expect(sink.spoken).toEqual([]);
  });

  it('allows a new turn to speak after a reset', () => {
    const sink = recorder();
    const queue = new SpeechQueue(sink);

    queue.speakWhole('First reply.');
    queue.reset();
    queue.speakWhole('Second reply.');

    expect(sink.spoken).toEqual(['First reply.', 'Second reply.']);
  });
});
