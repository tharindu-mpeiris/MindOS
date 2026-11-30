/**
 * The two short tones that confirm voice started and stopped — the audible
 * equivalent of someone looking up when you say their name.
 *
 * Synthesised, so there is no audio file to ship. A rising pair means
 * "listening", a falling pair means "stopped".
 */
export function playTone(kind: 'start' | 'stop'): void {
  try {
    const context = new AudioContext();
    const notes = kind === 'start' ? [660, 880] : [880, 560];

    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = context.currentTime + index * 0.11;

      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.1, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.11);
    });

    window.setTimeout(() => void context.close(), 400);
  } catch {
    // No audio output: the dock's visual state change still tells the user.
  }
}
