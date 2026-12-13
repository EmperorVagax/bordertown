import { describe, it, expect } from 'vitest';
import { SFX_DEFS, lengthOf, canPlay, MIN_GAP, type SfxName } from '../src/audio/synth';

describe('generated sound effects', () => {
  const names = Object.keys(SFX_DEFS) as SfxName[];
  it('every recipe has sane layers (positive pitch, duration and level)', () => {
    for (const n of names) {
      const d = SFX_DEFS[n];
      expect(d.volume).toBeGreaterThan(0); expect(d.volume).toBeLessThanOrEqual(1);
      expect(d.layers.length).toBeGreaterThan(0);
      for (const l of d.layers) {
        expect(l.f0).toBeGreaterThan(0); if (l.f1 !== undefined) expect(l.f1).toBeGreaterThan(0);
        expect(l.dur).toBeGreaterThan(0); expect(l.gain).toBeGreaterThan(0); expect(l.gain).toBeLessThanOrEqual(1);
      }
      expect(lengthOf(n)).toBeLessThan(2);
    }
  });
  it('rapid repeats of one sound are dropped', () => {
    expect(canPlay(undefined, 1)).toBe(true);
    expect(canPlay(1, 1 + MIN_GAP / 2)).toBe(false);
    expect(canPlay(1, 1 + MIN_GAP)).toBe(true);
  });
});
