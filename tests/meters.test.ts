import { describe, expect, it } from 'vitest';
import { Campaign } from '../src/campaign/campaign';
import { applyDelta, checkLose, initMeters, METERS, recordFundsAtClose, snapshot } from '../src/campaign/meters';
import { reportRows } from '../src/campaign/shift';
import { createState, loadState } from '../src/campaign/state';
import { createEconomy } from '../src/economy/economy';
import { contrabandSeized, smugglerThrough, travellerAdmitted, wrongDeny } from '../src/economy/income';

const started = () => { const c = new Campaign(createEconomy()); c.rng = () => 0.99; c.begin(); return c; };

describe('meters', () => {
  it('start neutral and keep values an old save already has', () => {
    const s = createState({ meters: { trust: 70 } }); initMeters(s);
    expect(snapshot(s)).toEqual({ security: METERS.start, trade: METERS.start, trust: 70 });
  });
  it('clamp and report only what moved', () => {
    const s = createState(); initMeters(s);
    expect(applyDelta(s, { trust: 80, trade: 0 })).toEqual({ trust: 50 });
    expect(s.meters.trust).toBe(100);
  });
  it('move with what happens on shift', () => {
    const c = started(); const seen: unknown[] = [];
    c.bus.on('metersChanged', e => seen.push(e.change));
    travellerAdmitted(c.eco, null); contrabandSeized(c.eco, null); smugglerThrough(c.eco, null); wrongDeny(c.eco, null);
    c.bus.emit('travellerDenied', { id: 1 });
    expect(c.meters).toEqual({ security: 47, trade: 50, trust: 43 });
    expect(seen).toHaveLength(5);
  });
  it('do not move off shift', () => {
    const c = new Campaign(createEconomy());
    smugglerThrough(c.eco, null);
    expect(c.meters.security).toBe(50);
  });
  it('show in the report with their change', () => {
    const c = started(); c.tick(c.shiftLength);
    contrabandSeized(c.eco, null);
    const r = c.endShift()!;
    expect(r.meterChange).toEqual({ security: 3 });
    const rows = reportRows(r).map(x => `${x.label} ${x.value}`);
    expect(rows).toContain('Security 53 (+3)');
    expect(rows).toContain('Trust 50');
  });
  it('closing early costs trade and trust', () => {
    const c = started(); const r = c.endShift()!;
    expect(r.meterChange).toEqual({ trade: -4, trust: -2 });
  });
});

describe('lose conditions', () => {
  it('dismissed when trust hits zero, overrun when security does', () => {
    const s = createState(); initMeters(s);
    expect(checkLose(s)).toBeNull();
    s.meters.security = 0; expect(checkLose(s)).toBe('overrun');
    s.meters.trust = 0; expect(checkLose(s)).toBe('dismissed');
  });
  it('bankrupt after three shifts in a row in debt', () => {
    const s = createState(); initMeters(s);
    recordFundsAtClose(s, -5); recordFundsAtClose(s, -5); recordFundsAtClose(s, 1);
    expect(s.brokeDays).toBe(0);
    recordFundsAtClose(s, -1); recordFundsAtClose(s, -1); expect(checkLose(s)).toBeNull();
    recordFundsAtClose(s, -1); expect(checkLose(s)).toBe('bankrupt');
  });
  it('end the run at the end of the shift and stop the next day', () => {
    const c = started(); c.tick(c.shiftLength);
    let lost: string | null = null; c.bus.on('campaignLost', e => { lost = e.reason; });
    c.moveMeters({ trust: -100 });
    const r = c.endShift()!;
    expect(r.loseReason).toBe('dismissed'); expect(lost).toBe('dismissed'); expect(c.lost).toBe('dismissed');
    c.nextDay();
    expect(c.day).toBe(1);
  });
  it('a lost run survives a save and load', () => {
    const m = new Map<string, string>(); const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    store.setItem('bordertown.campaign', JSON.stringify({ ...createState({ brokeDays: 2, lost: 'bankrupt' }) }));
    expect(loadState(store)).toMatchObject({ brokeDays: 2, lost: 'bankrupt' });
  });
});
