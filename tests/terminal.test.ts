import { describe, it, expect } from 'vitest';
import { COUNTRIES } from '../src/data/people';
import { LORE, SEAL_REGISTRY } from '../src/sim/terminal';
import { hasSeal, sealSvg } from '../src/ui/seals';

describe('checkpoint terminal', () => {
  it('lists a described seal for every country that sends travellers', () => {
    expect(SEAL_REGISTRY.map(s => s.country)).toEqual(COUNTRIES.map(c => c.id));
    for (const s of SEAL_REGISTRY) {
      expect(hasSeal(s.country)).toBe(true);
      expect(s.seal).not.toBe('No seal on file');
    }
  });

  it('draws every seal differently, in the same ink, so only the emblem tells them apart', () => {
    const svgs = COUNTRIES.map(c => sealSvg(c.id));
    expect(new Set(svgs).size).toBe(svgs.length);
    const inks = svgs.map(s => new Set(s.match(/#[0-9a-f]{6}/gi)));
    for (const i of inks) expect(i).toEqual(inks[0]);
  });

  it('has lore files with unique ids, and one tells the player to use the registry', () => {
    expect(new Set(LORE.map(l => l.id)).size).toBe(LORE.length);
    expect(LORE.every(l => l.title && l.body.length > 0)).toBe(true);
    expect(LORE.some(l => l.body.join(' ').includes('registry'))).toBe(true);
  });
});
