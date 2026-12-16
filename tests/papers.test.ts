import { describe, it, expect } from 'vitest';
import { generateIdentity, forgeries, formatDate, addDays, GAME_DATE, countryById, ITEM_KINDS, DEFAULT_PAPERS, type Identity } from '../src/sim/papers';
import { inspect, RULES } from '../src/sim/inspection';
import { COUNTRIES } from '../src/data/people';

const seeded = (s = 9) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
const many = (n: number) => { const r = seeded(); return Array.from({ length: n }, () => generateIdentity(r)); };
const withExpiry = (expires: string): Identity =>
  ({ passport: { name: 'Oleg Petrov', sex: 'M', heightCm: 180, photoMatches: true, country: 'aldermoor', expires, issued: '1985-01-01', seal: 'aldermoor' }, items: [] });

describe('passports and items', () => {
  it('the game date is 12 March 1988', () => {
    expect(GAME_DATE).toBe('1988-03-12');
    expect(formatDate(GAME_DATE)).toBe('12 Mar 1988');
    expect(addDays('1988-02-28', 2)).toBe('1988-03-01'); // 1988 is a leap year
  });

  it('generates complete, plausible passports from the name lists', () => {
    for (const id of many(400)) {
      const p = id.passport, c = countryById(p.country)!;
      expect(c).toBeDefined();
      const [first, last] = p.name.split(' ');
      expect((p.sex === 'M' ? c.male : c.female)).toContain(first);
      expect(c.surnames).toContain(last);
      expect(p.heightCm).toBeGreaterThanOrEqual(150);
      expect(p.heightCm).toBeLessThanOrEqual(194);
      expect(p.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const it of id.items) expect(ITEM_KINDS[it.kind]).toBeDefined();
    }
  });

  it('mixes are roughly as configured: mostly Aldermoor, some expired, some photo mismatches, some embassy papers', () => {
    const ids = many(2000);
    const share = (f: (i: Identity) => boolean) => ids.filter(f).length / ids.length;
    expect(share(i => i.passport.country === 'aldermoor')).toBeGreaterThan(0.6);
    expect(new Set(ids.map(i => i.passport.country)).size).toBe(COUNTRIES.length);
    expect(share(i => i.passport.expires < GAME_DATE)).toBeCloseTo(DEFAULT_PAPERS.expiredChance, 1);
    expect(share(i => !i.passport.photoMatches)).toBeCloseTo(DEFAULT_PAPERS.photoMismatch, 1);
    expect(share(i => i.items.some(x => x.kind === 'embassyPapers'))).toBeCloseTo(DEFAULT_PAPERS.embassyPapers, 1);
    expect(share(i => i.passport.sex === 'F')).toBeCloseTo(0.5, 1);
  });

  it('only an expired passport is a reason to deny entry (for now)', () => {
    expect(RULES.map(r => r.id)).toEqual(['passportExpired']);
    expect(inspect(withExpiry('1988-03-12')).admit).toBe(true);  // valid through its last day
    expect(inspect(withExpiry('1990-01-01')).admit).toBe(true);
    const v = inspect(withExpiry('1988-03-11'));
    expect(v.admit).toBe(false);
    expect(v.reasons).toEqual(['Passport expired on 11 Mar 1988']);
    const odd = withExpiry('1991-05-05'); odd.passport.photoMatches = false;
    expect(inspect(odd).admit).toBe(true); // a mismatched photo is no rule of inspect(): the booth only sometimes spots forgeries
  });

  it('forgeries: wrong photo, wrong seal and a future issue date are listed; expiry is not one', () => {
    expect(forgeries(withExpiry('1980-01-01'))).toEqual([]);
    const f = withExpiry('1990-01-01');
    f.passport.photoMatches = false; f.passport.seal = 'rhosenburg'; f.passport.issued = '1988-03-13';
    expect(forgeries(f)).toEqual(['Photo does not match the holder', 'Wrong seal: Rhosenburg seal on an Aldermoor passport', "Issued on 13 Mar 1988, a date that hasn't come yet"]);
  });

  it('generated forgery shares match the options, and honest passports carry their own seal and a past issue date', () => {
    const ids = many(3000);
    const share = (f: (i: Identity) => boolean) => ids.filter(f).length / ids.length;
    expect(share(i => i.passport.seal !== i.passport.country)).toBeCloseTo(DEFAULT_PAPERS.sealForged, 1);
    expect(share(i => i.passport.issued > GAME_DATE)).toBeCloseTo(DEFAULT_PAPERS.issuedForged, 1);
    for (const i of ids) if (i.passport.issued <= GAME_DATE) expect(i.passport.issued < i.passport.expires).toBe(true);
  });
});
