import { describe, it, expect } from 'vitest';
import { createEconomy, transact, onTransaction, tickEconomy, canAfford, formatMoney, formatDelta, REASONS, type Transaction } from '../src/economy/economy';
import { travellerAdmitted, PRICES } from '../src/economy/income';
import { floaterFor, floaterPose, FLOAT } from '../src/economy/floaters';
import { createUnits, updateUnits } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, INSPECTOR_SPOT } from '../src/sim/checkpoint';

const seeded = (s = 7) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

describe('economy', () => {
  it('starts with the given funds and an empty ledger', () => {
    const eco = createEconomy(50);
    expect(eco.funds).toBe(50);
    expect(eco.ledger).toEqual([]);
    expect(createEconomy().funds).toBe(0);
  });

  it('income and losses change the funds and are recorded with their reason, balance and time', () => {
    const eco = createEconomy(10);
    tickEconomy(eco, 1.5);
    const a = transact(eco, 2, 'admission', { at: { x: 5, y: 6 } })!;
    const b = transact(eco, -7, 'adjustment', { note: 'test' })!;
    expect(eco.funds).toBe(5);
    expect(a).toMatchObject({ amount: 2, reason: 'admission', balance: 12, time: 1.5, at: { x: 5, y: 6 } });
    expect(b).toMatchObject({ amount: -7, reason: 'adjustment', balance: 5, at: null, note: 'test' });
    expect(b.id).toBeGreaterThan(a.id);
    expect(eco.ledger).toEqual([a, b]);
    expect(eco.totals).toEqual({ admission: 2, adjustment: -7 });
  });

  it('ignores zero and non-finite amounts, rounds to whole dollars', () => {
    const eco = createEconomy();
    expect(transact(eco, 0, 'admission')).toBeNull();
    expect(transact(eco, NaN, 'admission')).toBeNull();
    expect(transact(eco, 0.4, 'admission')).toBeNull();
    expect(transact(eco, 2.6, 'admission')!.amount).toBe(3);
    expect(eco.ledger.length).toBe(1);
  });

  it('funds can go into debt; canAfford tells spenders whether they may', () => {
    const eco = createEconomy(3);
    expect(canAfford(eco, 3)).toBe(true);
    expect(canAfford(eco, 4)).toBe(false);
    transact(eco, -5, 'adjustment');
    expect(eco.funds).toBe(-2);
  });

  it('tells every listener about each transaction, and stops when unsubscribed', () => {
    const eco = createEconomy();
    const seen: Transaction[] = [], seen2: number[] = [];
    const off = onTransaction(eco, tx => seen.push(tx));
    onTransaction(eco, tx => seen2.push(tx.balance));
    transact(eco, 2, 'admission');
    off();
    transact(eco, -1, 'adjustment');
    expect(seen.map(t => t.amount)).toEqual([2]);
    expect(seen2).toEqual([2, 1]);
  });

  it('keeps the ledger capped, dropping the oldest', () => {
    const eco = createEconomy(0, 3);
    for (let i = 1; i <= 5; i++) transact(eco, i, 'admission');
    expect(eco.ledger.map(t => t.amount)).toEqual([3, 4, 5]);
    expect(eco.funds).toBe(15);
  });

  it('every reason has a label', () => {
    for (const r of Object.values(REASONS)) expect(r.label.length).toBeGreaterThan(0);
  });

  it('formats money for the counter and the floating numbers', () => {
    expect(formatMoney(0)).toBe('$0');
    expect(formatMoney(1250)).toBe('$1,250');
    expect(formatMoney(-40)).toBe('-$40');
    expect(formatDelta(2)).toBe('+$2');
    expect(formatDelta(-15)).toBe('-$15');
  });
});

describe('income', () => {
  it('an admitted traveller pays the entry fee, shown at the given spot', () => {
    const eco = createEconomy();
    const tx = travellerAdmitted(eco, { x: 100, y: 80 })!;
    expect(PRICES.admission).toBe(2);
    expect(tx).toMatchObject({ amount: 2, reason: 'admission', at: { x: 100, y: 80 } });
    expect(eco.funds).toBe(2);
  });

  it('a running checkpoint earns $2 for each traveller it admits, and nothing for the ones denied', () => {
    const units = createUnits(seeded(3)).filter(u => u.role !== 'citizen');
    const cp = createCheckpoint(units, { spawnEvery: [1, 2], checkTime: [1, 1.5], catchChance: 0 }, seeded(5));
    const eco = createEconomy();
    for (let i = 0; i < 60 * 60; i++) {
      for (const r of updateCheckpoint(cp, units, 1 / 60)) if (r.admit) travellerAdmitted(eco, INSPECTOR_SPOT);
      updateUnits(units, 1 / 60);
    }
    expect(cp.served).toBeGreaterThan(3);
    expect(cp.denied).toBeGreaterThan(0); // denied travellers pay nothing
    expect(eco.funds).toBe(cp.served * PRICES.admission);
    expect(eco.totals.admission).toBe(eco.funds);
  });
});

describe('floating money', () => {
  const tx = (amount: number, at: { x: number; y: number } | null = { x: 50, y: 50 }, id = 1): Transaction =>
    ({ id, amount, reason: 'admission', balance: 0, time: 0, at });

  it('green "+$2" for income, red "-$X" for losses, none without a place', () => {
    expect(floaterFor(tx(2))).toMatchObject({ text: '+$2', color: FLOAT.gain, x: 50, y: 50 });
    expect(floaterFor(tx(-5))).toMatchObject({ text: '-$5', color: FLOAT.loss });
    expect(floaterFor(tx(2, null))).toBeNull();
  });

  it('rises, sways side to side, fades out and finishes', () => {
    const f = floaterFor(tx(2))!;
    const xs: number[] = [];
    let lastY = Infinity;
    for (let t = 0; t <= FLOAT.life; t += 0.05) {
      f.t = t;
      const p = floaterPose(f);
      expect(p.y).toBeLessThanOrEqual(lastY + 1e-9);
      lastY = p.y; xs.push(p.x);
    }
    expect(Math.max(...xs) - 50).toBeGreaterThan(FLOAT.sway * 0.8);
    expect(50 - Math.min(...xs)).toBeGreaterThan(FLOAT.sway * 0.8);
    f.t = 0.3; expect(floaterPose(f).alpha).toBe(1);
    f.t = FLOAT.life; expect(floaterPose(f)).toMatchObject({ alpha: 0, done: true });
    expect(50 - floaterPose(f).y).toBeCloseTo(FLOAT.rise);
  });

  it('two numbers at the same spot at once are stacked, not drawn on top of each other', () => {
    const a = floaterFor(tx(2, { x: 50, y: 50 }, 1))!;
    const b = floaterFor(tx(2, { x: 50, y: 50 }, 2), [a])!;
    expect(b.y).toBe(a.y - FLOAT.stack);
    a.t = 1.5; // the first one is well on its way: no need to stack
    expect(floaterFor(tx(2, { x: 50, y: 50 }, 3), [a])!.y).toBe(50);
  });
});

import { forgerCaught, forgerMissed, wrongDeport } from '../src/economy/income';
describe('forgery money', () => {
  it('rewards a caught forger and fines missed forgeries and wrongful deportations', () => {
    const eco = createEconomy(0);
    forgerCaught(eco, null); expect(eco.funds).toBe(PRICES.forgerCaught);
    forgerMissed(eco, null); expect(eco.funds).toBe(PRICES.forgerCaught - PRICES.forgerMissed);
    wrongDeport(eco, null); expect(eco.funds).toBe(PRICES.forgerCaught - PRICES.forgerMissed - PRICES.wrongDeport);
    expect(eco.totals.bounty).toBe(PRICES.forgerCaught);
    expect(eco.totals.fine).toBe(-PRICES.forgerMissed - PRICES.wrongDeport);
  });
});
