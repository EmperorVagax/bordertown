import { describe, it, expect } from 'vitest';
import { createBlood, addBlood, dryBlood } from '../src/combat/blood';
import { FX, dryness, dryFade, dryGoneAt, bloodLook } from '../src/combat/effects';

const d = FX.bloodDry;

describe('blood drying', () => {
  it('stays fresh, darkens, then fades out over minutes', () => {
    expect(dryness(0)).toBe(0);
    expect(dryness(d.freshFor)).toBe(0);
    expect(dryness(d.freshFor + d.darkenOver)).toBe(1);
    expect(dryFade(d.fadeFrom)).toBe(1);
    expect(dryFade(dryGoneAt())).toBe(0);
    expect(dryGoneAt()).toBeGreaterThanOrEqual(240); // several minutes
    const blob = { x: 0, y: 0, r: 3, color: 0xaa0000, alpha: 0.8 };
    expect(bloodLook({ ...blob, age: 0 })).toEqual({ color: 0xaa0000, alpha: 0.8 });
    expect(bloodLook({ ...blob, age: d.freshFor + d.darkenOver }).color).toBe(d.driedColor);
  });

  it('removes dried blobs without touching their alpha (the cleanup crew owns that)', () => {
    const b = createBlood();
    addBlood(b, [{ x: 0, y: 0, r: 3, color: 0xaa0000, alpha: 0.8 }]);
    const v0 = b.version;
    for (let t = 0; t < dryGoneAt() - 5; t += 0.5) dryBlood(b, 0.5);
    expect(b.blobs.length).toBe(1);
    expect(b.blobs[0].alpha).toBe(0.8);
    expect(b.version).toBeGreaterThan(v0);
    for (let t = 0; t < 10; t += 0.5) dryBlood(b, 0.5);
    expect(b.blobs.length).toBe(0);
  });
});
