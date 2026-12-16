import { describe, expect, it } from 'vitest';
import { DAYS, EVENT_POOL, FIXED_EVENTS, eventEligible, fixedEventsFor, pickRandomEvent } from '../src/content';
import { actFor, dueEvents, EVENTS, planDay } from '../src/campaign/dailyEvents';
import { Campaign } from '../src/campaign/campaign';
import { reportRows } from '../src/campaign/shift';
import { createState } from '../src/campaign/state';
import { createEconomy } from '../src/economy/economy';

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

describe('event content', () => {
  it('every scripted day points at a real fixed event, and ids are unique', () => {
    const ids = FIXED_EVENTS.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of DAYS) for (const id of d.fixedEvents) expect(ids).toContain(id);
    expect(new Set(EVENT_POOL.map(e => e.id)).size).toBe(EVENT_POOL.length);
  });
  it('follows the design doc story days', () => {
    expect(DAYS.map(d => d.day)).toEqual([1, 3, 6, 8, 10, 13, 15, 18, 20, 23, 26, 28, 30]);
    expect(fixedEventsFor(30).map(e => e.id)).toEqual(['treaty-day']);
    expect(fixedEventsFor(2)).toEqual([]);
  });
  it('gates random events by day window and by what is unlocked', () => {
    const truck = EVENT_POOL.find(e => e.id === 'broken-truck')!;
    expect(eventEligible(truck, 12)).toBe(false);
    expect(eventEligible(truck, 12, ['traffic:truck'])).toBe(true);
    expect(eventEligible({ id: 'x', title: '', text: '', minDay: 2, maxDay: 4 }, 5)).toBe(false);
    const pool = [{ id: 'a', title: '', text: '', requires: ['u'] }, { id: 'b', title: '', text: '' }];
    expect(pickRandomEvent(1, () => 0, pool)?.id).toBe('b');
    expect(pickRandomEvent(1, () => 0, pool, ['u'])?.id).toBe('a');
  });
});

describe('planning a day', () => {
  it('maps days to the four acts', () => {
    expect([1, 5, 6, 12, 13, 22, 23, 30].map(actFor)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('places scripted events on the clock even when no random event rolls', () => {
    const plan = planDay(8, 100, () => 0.99);
    expect(plan.map(p => [p.def.id, p.kind, p.at])).toEqual([['ministry-inspection', 'fixed', 50]]);
  });
  it('rolls at most two random events, never the same one twice, inside the window', () => {
    for (let seed = 1; seed < 200; seed++) {
      const plan = planDay(16, 300, lcg(seed), ['traffic:truck']);
      const rnd = plan.filter(p => p.kind === 'random');
      expect(rnd.length).toBeLessThanOrEqual(EVENTS.maxRandom);
      expect(new Set(rnd.map(p => p.def.id)).size).toBe(rnd.length);
      for (const p of rnd) { expect(p.at).toBeGreaterThanOrEqual(300 * EVENTS.window[0]); expect(p.at).toBeLessThanOrEqual(300 * EVENTS.window[1]); }
      expect(plan.map(p => p.at)).toEqual([...plan.map(p => p.at)].sort((a, b) => a - b));
    }
  });
  it('rolls more often in later acts', () => {
    const count = (day: number) => { let n = 0; const r = lcg(7); for (let i = 0; i < 2000; i++) n += planDay(day, 100, r).filter(p => p.kind === 'random').length; return n; };
    expect(count(25)).toBeGreaterThan(count(2) * 2);
  });
  it('fires each event once, when its time comes', () => {
    const plan = planDay(8, 100, seq(0, 0, 0.5, 0.99));
    expect(plan).toHaveLength(2);
    expect(dueEvents(plan, 10)).toEqual([]);
    expect(dueEvents(plan, 60).length).toBe(2);
    expect(dueEvents(plan, 100)).toEqual([]);
  });
});

describe('events in the campaign', () => {
  it('fire on the shift clock, move meters and funds, and show in the report', () => {
    const eco = createEconomy(100);
    const c = new Campaign(eco, createState({ day: 13, unlocks: ['traffic:truck'] }), undefined, 100);
    c.rng = () => 0.99; // no random events
    const seen: string[] = []; c.bus.on('eventTriggered', e => seen.push(`${e.kind}:${e.id}`));
    c.begin();
    c.today.push({ def: EVENT_POOL.find(e => e.id === 'broken-truck')!, kind: 'random', at: 40, fired: false });
    c.tick(20);
    expect(seen).toEqual([]);
    c.tick(15); // the protest at 30 %
    expect(seen).toEqual(['fixed:husher-protest']);
    expect(c.meters).toMatchObject({ security: 47, trust: 48 });
    expect(c.state.unlocks).toContain('event:husher-protest');
    c.tick(10);
    expect(seen).toEqual(['fixed:husher-protest', 'random:broken-truck']);
    expect(eco.funds).toBe(80);
    c.tick(60);
    const r = c.endShift()!;
    expect(r.events).toEqual(['Protest at the gate', 'Broken-down truck']);
    expect(r.lost).toBe(20);
    expect(reportRows(r).map(x => `${x.label}: ${x.value}`)).toContain('Events: Protest at the gate, Broken-down truck');
  });
  it('does not fire while the report is up, and plans fresh for the next day', () => {
    const c = new Campaign(createEconomy(), undefined, undefined, 100);
    c.rng = () => 0.99;
    c.begin(); c.endShift();
    const seen: string[] = []; c.bus.on('eventTriggered', e => seen.push(e.id));
    c.tick(100);
    expect(seen).toEqual([]);
    c.nextDay(); // day 2: nothing scripted
    expect(c.day).toBe(2);
    expect(c.today).toEqual([]);
  });
});
