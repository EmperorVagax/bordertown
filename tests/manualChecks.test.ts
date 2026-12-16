import { describe, it, expect } from 'vitest';
import { CHECKS, CHECK_IDS, automate, finding, flagged, inspectorCanSpot, makeWatchList, makeWanted, onWatchList, WATCH_LIST_SIZE, type Automation } from '../src/sim/manualChecks';
import { createUnits } from '../src/sim/units';
import { createCheckpoint, newWatchList, spawnTraveller, travellerById } from '../src/sim/checkpoint';
import { GAME_DATE, type Identity } from '../src/sim/papers';

const seeded = (s = 7) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
const papers = (over: Partial<Identity['passport']> = {}): Identity => ({
  passport: { name: 'Irina Volkar', sex: 'F', heightCm: 168, photoMatches: true, country: 'aldermoor', expires: '1990-01-01', issued: '1985-01-01', seal: 'aldermoor', ...over }, items: [],
});

describe('manual checks', () => {
  it('lists the three checks from the design doc, each with its automation upgrade', () => {
    expect(CHECK_IDS).toEqual(['photo', 'dates', 'watchList']);
    expect(CHECKS.photo.automation).toBe('Photo light box');
    expect(CHECKS.dates.automation).toBe('Date stamp machine');
    expect(CHECKS.watchList.automation).toBe('Ministry telex');
  });

  it('each check finds its own problem', () => {
    const list = [{ name: 'Irina Volkar', country: 'aldermoor', sex: 'F' as const, reason: 'Forger' }];
    expect(CHECK_IDS.map(c => finding(c, papers(), GAME_DATE, []))).toEqual([null, null, null]);
    expect(finding('photo', papers({ photoMatches: false }), GAME_DATE, [])).toMatch(/Photo/);
    expect(finding('dates', papers({ expires: '1988-03-11' }), GAME_DATE, [])).toMatch(/Expired on 11 Mar 1988/);
    expect(finding('dates', papers({ expires: GAME_DATE }), GAME_DATE, [])).toBeNull(); // valid through its last day
    expect(finding('dates', papers({ issued: '1988-04-01' }), GAME_DATE, [])).toMatch(/hasn't come yet/);
    expect(finding('watchList', papers(), GAME_DATE, list)).toBe('On the watch list: forger');
  });

  it('nothing is flagged for the player until a check is automated', () => {
    const bad = papers({ photoMatches: false, expires: '1987-01-01' });
    const a: Automation = new Set();
    expect(flagged(a, bad, GAME_DATE, [])).toEqual([]);
    automate(a, 'photo');
    expect(flagged(a, bad, GAME_DATE, []).map(f => f.check)).toEqual(['photo']);
    automate(a, 'dates');
    expect(flagged(a, bad, GAME_DATE, []).map(f => f.check)).toEqual(['photo', 'dates']);
  });

  it('the inspector only hints at what an automated check covers, never the seal', () => {
    const bad = papers({ photoMatches: false, seal: 'tarsia' });
    expect(inspectorCanSpot(new Set(), bad, GAME_DATE)).toEqual([]);
    expect(inspectorCanSpot(new Set(['photo', 'dates', 'watchList']), bad, GAME_DATE)).toEqual(['Photo does not match the holder']);
  });
});

describe('watch list', () => {
  it('has a few different names, each with a reason', () => {
    const list = makeWatchList(seeded());
    expect(list).toHaveLength(WATCH_LIST_SIZE);
    expect(new Set(list.map(e => e.name)).size).toBe(WATCH_LIST_SIZE);
    expect(list.every(e => e.reason.length > 0)).toBe(true);
  });

  it('a wanted traveller carries a listed name and country', () => {
    const e = { name: 'Oleg Malek', country: 'rhosenburg', sex: 'M' as const, reason: 'Forger' };
    const id = makeWanted(papers(), e);
    expect(id.passport).toMatchObject({ name: 'Oleg Malek', sex: 'M', country: 'rhosenburg', seal: 'rhosenburg' });
    expect(onWatchList([e], id.passport)).toBe(e);
    expect(makeWanted(papers({ seal: 'tarsia' }), e).passport.seal).toBe('tarsia'); // a forged seal stays forged
  });

  it('the checkpoint sends some listed people, and a new day brings a new list', () => {
    const units = createUnits(seeded(3)).filter(u => u.role !== 'citizen');
    const cp = createCheckpoint(units, { wantedChance: 1 }, seeded());
    expect(cp.watchList).toHaveLength(WATCH_LIST_SIZE);
    expect(cp.automated.size).toBe(0);
    const u = spawnTraveller(cp, units)!;
    expect(onWatchList(cp.watchList, travellerById(cp, u.id)!.identity.passport)).toBeDefined();
    const before = cp.watchList.map(e => e.name).join();
    newWatchList(cp);
    expect(cp.watchList.map(e => e.name).join()).not.toBe(before);
  });
});
