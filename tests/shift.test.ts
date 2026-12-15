import { describe, expect, it } from 'vitest';
import { createEconomy, transact } from '../src/economy/economy';
import { Campaign } from '../src/campaign/campaign';
import { closeShift, createShift, earlyCloseFine, formatClock, inOvertime, recordProcessed, recordTransaction, reportRows, shiftOvertime, shiftRemaining, tickShift } from '../src/campaign/shift';

describe('shift clock', () => {
  it('counts down, then into overtime', () => {
    const s = createShift(1, 120);
    tickShift(s, 30);
    expect(shiftRemaining(s)).toBe(90);
    expect(inOvertime(s)).toBe(false);
    tickShift(s, 100);
    expect(shiftRemaining(s)).toBe(0);
    expect(shiftOvertime(s)).toBe(10);
    expect(inOvertime(s)).toBe(true);
  });
  it('fines each started minute left when closing early, nothing once time is up', () => {
    const s = createShift(1, 300);
    expect(earlyCloseFine(s, 5)).toBe(25);
    tickShift(s, 179); // 121 s left: 3 started minutes
    expect(earlyCloseFine(s, 5)).toBe(15);
    tickShift(s, 200);
    expect(earlyCloseFine(s, 5)).toBe(0);
  });
  it('formats the clock', () => {
    expect(formatClock(342)).toBe('5:42');
    expect(formatClock(0.2)).toBe('0:01');
    expect(formatClock(-3)).toBe('0:00');
  });
});

describe('shift report', () => {
  it('sums travellers, money and mistakes, and charges for closing early', () => {
    const eco = createEconomy(10); const s = createShift(2, 360);
    recordProcessed(s, 'admitted'); recordProcessed(s, 'admitted'); recordProcessed(s, 'denied');
    recordTransaction(s, { amount: 2, reason: 'admission' });
    recordTransaction(s, { amount: 5, reason: 'bounty' });
    recordTransaction(s, { amount: -3, reason: 'fine' });
    recordTransaction(s, { amount: -20, reason: 'smuggling' });
    recordTransaction(s, { amount: -50, reason: 'hire' }); // spending is a loss, not a mistake
    tickShift(s, 300); // one minute left
    const r = closeShift(s, eco);
    expect(r).toMatchObject({ day: 2, admitted: 2, denied: 1, processed: 3, earned: 7, mistakes: 2, earlyFine: 5, closedEarly: true, overtime: 0 });
    expect(r.lost).toBe(3 + 20 + 50 + 5);
    expect(r.net).toBe(7 - 78);
    expect(eco.funds).toBe(5);
    expect(eco.ledger[eco.ledger.length - 1].reason).toBe('earlyClose');
    // a closed shift counts nothing more and is not fined twice
    recordProcessed(s, 'admitted'); recordTransaction(s, { amount: 9, reason: 'admission' });
    expect(s.stats.admitted).toBe(2);
    expect(closeShift(s, eco).earlyFine).toBe(0);
  });
  it('flags overtime and skips the fine when the clock has run out', () => {
    const eco = createEconomy(); const s = createShift(1, 60);
    tickShift(s, 75);
    const r = closeShift(s, eco);
    expect(r).toMatchObject({ closedEarly: false, earlyFine: 0, overtime: 15 });
    const rows = reportRows(r).map(x => x.label);
    expect(rows).toContain('Overtime');
    expect(rows).not.toContain('Closed early');
    expect(rows[rows.length - 1]).toBe('Net for the day');
  });
});

describe('campaign day loop', () => {
  it('runs a shift, reports it and moves on to the next day', () => {
    const eco = createEconomy(); const c = new Campaign(eco, undefined, undefined, 60);
    const ends: number[] = []; c.bus.on('shiftEnded', e => ends.push(e.report.day));
    const days: number[] = []; c.bus.on('dayStarted', e => days.push(e.day));
    c.begin();
    expect(c.flow.phase).toBe('shift');
    expect(c.onShift).toBe(true);
    c.bus.emit('travellerAdmitted', { id: 1 });
    c.bus.emit('travellerDenied', { id: 2 });
    transact(eco, 2, 'admission'); transact(eco, -3, 'fine');
    c.tick(61);
    const r = c.endShift()!;
    expect(r).toMatchObject({ day: 1, processed: 2, earned: 2, lost: 3, mistakes: 1, overtime: 1, closedEarly: false });
    expect(c.flow.phase).toBe('report');
    expect(c.endShift()).toBeNull();
    c.tick(30); // the clock is stopped during the report
    expect(c.shift!.elapsed).toBe(61);
    c.nextDay();
    expect(c.day).toBe(2);
    expect(c.flow.phase).toBe('shift');
    expect(c.shift!.stats.admitted).toBe(0);
    expect(shiftRemaining(c.shift!)).toBe(60);
    expect(ends).toEqual([1]);
    expect(days).toEqual([1, 2]);
    expect(c.state.funds).toBe(-1);
  });
  it('charges for closing day 1 early', () => {
    const eco = createEconomy(100); const c = new Campaign(eco, undefined, undefined, 360);
    c.begin(); c.tick(60);
    const r = c.endShift()!;
    expect(r.earlyFine).toBe(25);
    expect(eco.funds).toBe(75);
    expect(r.lost).toBe(25);
  });
});
