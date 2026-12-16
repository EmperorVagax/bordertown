import { describe, expect, it } from 'vitest';
import { createStreak, isPerfect, multiplier, recordCall, STREAK } from '../src/campaign/streak';
import { Campaign } from '../src/campaign/campaign';
import { createState } from '../src/campaign/state';
import { reportRows } from '../src/campaign/shift';
import { createEconomy, transact } from '../src/economy/economy';

describe('streak multiplier', () => {
  it('steps up every 5 correct calls and caps at x3', () => {
    expect(multiplier(0)).toBe(1);
    expect(multiplier(4)).toBe(1);
    expect(multiplier(5)).toBe(1.5);
    expect(multiplier(10)).toBe(2);
    expect(multiplier(100)).toBe(STREAK.maxMult);
  });
  it('pays the multiplier share of the fee and resets on a mistake', () => {
    const s = createStreak();
    for (let i = 0; i < 4; i++) expect(recordCall(s, true, 4)).toBe(0);
    expect(recordCall(s, true, 4)).toBe(2); // x1.5 on $4
    expect(recordCall(s, false)).toBe(0);
    expect(s).toEqual({ count: 0, best: 5, mistakes: 1 });
  });
  it('perfect needs enough travellers and no mistakes', () => {
    expect(isPerfect(5, 0)).toBe(true);
    expect(isPerfect(4, 0)).toBe(false);
    expect(isPerfect(9, 1)).toBe(false);
  });
});

describe('streaks and perfect shifts in the campaign', () => {
  const run = () => { const c = new Campaign(createEconomy(0), createState({ day: 2 }), undefined, 100); c.rng = () => 0.99; c.begin(); c.rule = null; return c; };
  it('pays streak bonuses during the shift and announces changes', () => {
    const c = run(); const seen: number[] = [];
    c.bus.on('streakChanged', e => seen.push(e.count));
    for (let i = 0; i < 5; i++) c.recordCall(true, 4);
    expect(c.eco.funds).toBe(2);
    c.recordCall(false);
    expect(seen).toEqual([1, 2, 3, 4, 5, 0]);
  });
  it('a clean shift with enough travellers earns the perfect bonus', () => {
    const c = run(); let perfect = 0;
    c.bus.on('perfectShift', e => { perfect = e.bonus; });
    for (let i = 0; i < 6; i++) { c.bus.emit('travellerAdmitted', { id: i }); c.recordCall(true); }
    c.tick(200);
    const r = c.endShift()!;
    expect(r.perfect).toBe(true);
    expect(perfect).toBe(STREAK.perfectBonus);
    expect(r.funds).toBe(c.eco.funds);
    expect(r.bestStreak).toBe(6);
    expect(reportRows(r).some(x => x.label === 'Perfect shift')).toBe(true);
  });
  it('one fine or bad call spoils it, and the streak resets next shift', () => {
    const c = run();
    for (let i = 0; i < 6; i++) c.bus.emit('travellerAdmitted', { id: i });
    transact(c.eco, -3, 'fine');
    c.tick(200);
    expect(c.endShift()!.perfect).toBe(false);
    const d = run();
    for (let i = 0; i < 6; i++) d.bus.emit('travellerAdmitted', { id: i });
    d.recordCall(true); d.recordCall(false); d.tick(200);
    expect(d.endShift()!.perfect).toBe(false);
    d.nextDay();
    expect(d.streak.count).toBe(0);
  });
});
