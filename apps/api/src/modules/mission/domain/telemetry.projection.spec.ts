import {
  focusIntensityPct,
  heartbeatBand,
  pathConfidencePct,
  relevantPct,
  throughputPerSec,
} from './telemetry.projection';

describe('throughputPerSec', () => {
  it('divides calls by the window', () => {
    expect(throughputPerSec(60, 30)).toBe(2);
  });

  it('rounds to one decimal', () => {
    expect(throughputPerSec(10, 3)).toBe(3.3);
  });

  it('returns zero rather than Infinity for a zero-length window', () => {
    expect(throughputPerSec(10, 0)).toBe(0);
  });

  it('returns zero for an idle window', () => {
    expect(throughputPerSec(0, 30)).toBe(0);
  });
});

describe('pathConfidencePct', () => {
  it('is zero when there are no objectives to judge', () => {
    expect(pathConfidencePct(0, 0, 1)).toBe(0);
  });

  it('reaches 100 only with full completion and perfect reliability', () => {
    expect(pathConfidencePct(5, 5, 1)).toBe(100);
  });

  it('weights completion above reliability', () => {
    // All objectives done but every tool failing still beats no progress with
    // perfect tools — progress is 70% of the signal.
    expect(pathConfidencePct(5, 5, 0)).toBe(70);
    expect(pathConfidencePct(0, 5, 1)).toBe(30);
  });

  it('clamps an out-of-range ok rate instead of exceeding 100', () => {
    expect(pathConfidencePct(5, 5, 4)).toBe(100);
    expect(pathConfidencePct(5, 5, -1)).toBe(70);
  });
});

describe('focusIntensityPct', () => {
  const base = {
    lockPct: 100,
    suppressedSignals: 4,
    suppressibleSignals: 4,
    runningObjectives: 1,
  };

  it('is the lock strength when everything is suppressed and focus is single', () => {
    expect(focusIntensityPct(base)).toBe(100);
  });

  it('erodes when suppression is incomplete', () => {
    expect(focusIntensityPct({ ...base, suppressedSignals: 2 })).toBe(50);
  });

  it('halves for two concurrent objectives — the point of the posture', () => {
    expect(focusIntensityPct({ ...base, runningObjectives: 2 })).toBe(50);
  });

  it('treats no running objectives the same as one', () => {
    expect(focusIntensityPct({ ...base, runningObjectives: 0 })).toBe(100);
  });

  it('treats a mission with nothing to suppress as fully suppressed', () => {
    expect(
      focusIntensityPct({
        ...base,
        suppressedSignals: 0,
        suppressibleSignals: 0,
      }),
    ).toBe(100);
  });
});

describe('heartbeatBand', () => {
  it('is empty for no turns', () => {
    expect(heartbeatBand([])).toEqual([]);
  });

  it('pegs a fast turn and floors a slow one', () => {
    expect(heartbeatBand([400])).toEqual([100]);
    expect(heartbeatBand([8_000])).toEqual([0]);
  });

  it('clamps beyond the range rather than going negative or over 100', () => {
    expect(heartbeatBand([0, 60_000])).toEqual([100, 0]);
  });

  it('preserves input order', () => {
    expect(heartbeatBand([8_000, 400])).toEqual([0, 100]);
  });
});

describe('relevantPct', () => {
  it('is zero for an empty search space', () => {
    expect(relevantPct(0, 0)).toBe(0);
  });

  it('reports the share as a one-decimal percentage', () => {
    expect(relevantPct(1, 3)).toBe(33.3);
  });
});
