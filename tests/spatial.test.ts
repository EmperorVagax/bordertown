import { describe, it, expect } from 'vitest';
import { SPATIAL as C, panFor, gainFor, wetFor, lowpassFor, dryFor, pitchFor, listenerDistance, shotParams } from '../src/audio/spatial';

describe('spatial sound mapping', () => {
  it('measures distance in half view widths, so zoom scales it', () => {
    expect(listenerDistance(300, 0, 0, 0, 300)).toBeCloseTo(1);
    expect(listenerDistance(300, 0, 0, 0, 600)).toBeCloseTo(0.5);
  });
  it('pans by side, centre is 0, never hard to one ear', () => {
    expect(panFor(0, 400)).toBe(0);
    expect(panFor(-200, 400)).toBeLessThan(0);
    expect(panFor(200, 400)).toBeGreaterThan(0);
    expect(Math.abs(panFor(1e6, 400))).toBeCloseTo(C.maxPan);
  });
  it('close shots are full volume, mostly dry and bright', () => {
    expect(gainFor(0)).toBe(C.gain.near);
    expect(gainFor(C.near)).toBe(C.gain.near);
    expect(wetFor(0)).toBeCloseTo(C.wet.near);
    expect(lowpassFor(0)).toBeCloseTo(C.lowpass.near);
  });
  it('far shots are quieter, wetter and duller, monotonically', () => {
    let g = 2, w = -1, f = 1e9;
    for (let d = 0; d <= C.maxDist; d += 0.25) {
      expect(gainFor(d)).toBeLessThanOrEqual(g); expect(wetFor(d)).toBeGreaterThanOrEqual(w); expect(lowpassFor(d)).toBeLessThanOrEqual(f);
      g = gainFor(d); w = wetFor(d); f = lowpassFor(d);
    }
    expect(wetFor(C.far)).toBeCloseTo(C.wet.far);
    expect(dryFor(C.far)).toBeLessThan(dryFor(0));
  });
  it('is near-silent at and beyond max distance', () => {
    expect(gainFor(C.maxDist)).toBeCloseTo(C.gain.max);
    expect(gainFor(C.maxDist * 10)).toBeCloseTo(C.gain.max);
    expect(gainFor(C.maxDist)).toBeLessThan(0.05);
  });
  it('pitch varies within the spread', () => {
    expect(pitchFor(0)).toBeCloseTo(1 - C.pitchSpread);
    expect(pitchFor(0.5)).toBeCloseTo(1);
    expect(pitchFor(1)).toBeCloseTo(1 + C.pitchSpread);
  });
  it('shotParams combines them', () => {
    const p = shotParams(1000, 0, 0, 0, 400, 0.5);
    expect(p.pan).toBeGreaterThan(0.5);
    expect(p.d).toBeCloseTo(2.5);
    expect(p.wet).toBeGreaterThan(0.5);
  });
});
