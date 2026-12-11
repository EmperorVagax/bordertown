import { describe, it, expect } from 'vitest';
import { radialSlices, sliceAt, slicePath, polar, RADIAL } from '../src/ui/radial';

describe('radial menu geometry', () => {
  it('splits the ring evenly; the first slice is centred at the top', () => {
    for (const n of [1, 2, 3, 5, 8]) {
      const s = radialSlices(n);
      expect(s.length).toBe(n);
      const total = s.reduce((a, x) => a + (x.end - x.start), 0);
      expect(total).toBeCloseTo(Math.PI * 2);
      for (const x of s) expect(x.end - x.start).toBeCloseTo((Math.PI * 2) / n);
      expect(s[0].mid).toBe(0);
    }
    expect(radialSlices(0)).toEqual([]);
  });

  it('one option is the whole ring', () => {
    const r = (RADIAL.inner + RADIAL.outer) / 2;
    for (const a of [0, 1, 2.5, 4, 6]) { const p = polar(a, r); expect(sliceAt(1, p.x, p.y)).toBe(0); }
    expect(slicePath(100, 100, 30, 90, 0, Math.PI * 2, true)).toContain('A 90 90');
  });

  it('a tap picks the slice under it, nothing in the hole or far outside', () => {
    const r = (RADIAL.inner + RADIAL.outer) / 2;
    for (const n of [2, 3, 5]) for (const s of radialSlices(n)) {
      const p = polar(s.mid, r);
      expect(sliceAt(n, p.x, p.y)).toBe(s.index);
      const q = polar(s.start + 0.01, r);
      expect(sliceAt(n, q.x, q.y)).toBe(s.index);
    }
    expect(sliceAt(5, 0, -r)).toBe(0);           // straight up: the first
    expect(sliceAt(4, r, 0)).toBe(1);            // to the right: the second, going clockwise
    expect(sliceAt(3, 0, 5)).toBeNull();          // in the hole
    expect(sliceAt(3, 0, 400)).toBeNull();        // far away
  });
});
