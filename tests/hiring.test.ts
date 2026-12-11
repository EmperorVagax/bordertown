import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, type Unit } from '../src/sim/units';
import { canStand } from '../src/sim/pathfinding';
import { HIRES, hire, hireBlocked, hireSpot, hitHq, hqCenter } from '../src/sim/hiring';
import { createEconomy, onTransaction, type Transaction } from '../src/economy/economy';
import { floaterFor } from '../src/economy/floaters';
import { createCombat, orderAttack, updateCombat, setForce, setStance, type ShotEvent } from '../src/combat/combat';
import { WEAPONS } from '../src/combat/weapons';
import { HQ, TS } from '../src/config';

const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const count = (units: Unit[], type: string) => units.filter(u => u.type === type && u.role === 'player').length;

describe('starting units', () => {
  it('the town starts with 2 guards and 1 ranger (soldier)', () => {
    const units = createUnits(lcg(1));
    expect(count(units, 'guard')).toBe(2);
    expect(count(units, 'ranger')).toBe(1);
  });
});

describe('hiring at Ranger HQ', () => {
  it('a guard costs $20 and a soldier (ranger) $50', () => {
    expect(HIRES.map(h => [h.type, h.cost])).toEqual([['guard', 20], ['ranger', 50]]);
  });

  it('tapping the HQ building hits it; open ground does not', () => {
    const c = hqCenter();
    expect(hitHq(c.x, c.y)).toBe(true);
    expect(hitHq(HQ.x * TS + 1, HQ.y * TS + 1)).toBe(true);
    expect(hitHq((HQ.x + HQ.w) * TS + 20, c.y)).toBe(false);
  });

  it('pays through the economy, with a -$X floating up at HQ, and the new unit stands outside the door', () => {
    const units = createUnits(lcg(2)), eco = createEconomy(100);
    const txs: Transaction[] = [];
    onTransaction(eco, t => txs.push(t));
    const n = units.length;
    const g = hire(units, eco, 'guard')!;
    expect(g.type).toBe('guard'); expect(g.role).toBe('player');
    expect(units.length).toBe(n + 1);
    expect(new Set(units.map(u => u.id)).size).toBe(units.length);
    expect(eco.funds).toBe(80);
    expect(txs[0]).toMatchObject({ amount: -20, reason: 'hire' });
    const f = floaterFor(txs[0])!;
    expect(f.text).toBe('-$20');
    expect(hitHq(f.x, f.y, 12)).toBe(true);
    expect(canStand(g.x, g.y, g.r, 'staff')).toBe(true);
    expect(Math.hypot(g.x - hqCenter().x, g.y - hqCenter().y)).toBeLessThan(5 * TS);
    const r = hire(units, eco, 'ranger')!;
    expect(r.type).toBe('ranger'); expect(eco.funds).toBe(30);
    expect(Math.hypot(r.x - g.x, r.y - g.y)).toBeGreaterThan(g.r); // not on top of the last hire
  });

  it('a hire you cannot afford is blocked with a reason and charges nothing', () => {
    const units = createUnits(lcg(3)), eco = createEconomy(30);
    expect(hireBlocked(eco, 20)).toBeNull();
    expect(hireBlocked(eco, 50)).toMatch(/Not enough money/);
    const n = units.length;
    expect(hire(units, eco, 'ranger')).toBeNull();
    expect(units.length).toBe(n); expect(eco.funds).toBe(30); expect(eco.ledger.length).toBe(0);
  });

  it('hires keep finding free spots outside the door', () => {
    const units = createUnits(lcg(4)), eco = createEconomy(1000);
    for (let i = 0; i < 8; i++) hire(units, eco, 'guard');
    const hired = units.slice(-8);
    for (let i = 0; i < hired.length; i++) for (let j = i + 1; j < hired.length; j++)
      expect(Math.hypot(hired[i].x - hired[j].x, hired[i].y - hired[j].y)).toBeGreaterThan(1);
    const s = hireSpot(units);
    expect(canStand(s.x, s.y, 8, 'staff')).toBe(true);
  });

  it('hired units are armed like the rest: a soldier gets the rifle, a guard the pistol', () => {
    const units = createUnits(lcg(5)), eco = createEconomy(100);
    const r = hire(units, eco, 'ranger')!, g = hire(units, eco, 'guard')!;
    const combat = createCombat(units);
    setForce(combat, [r, g], 'lethal');
    expect(combat.arms.get(r.id)!.weapon).toBe('rifle');
    expect(combat.arms.get(g.id)!.weapon).toBe('pistol');
  });
});

describe('rifle burst fire', () => {
  const DT = 1 / 60;
  /** Shot times (s) for one shooter of `type` attacking the soldier, who can't be killed. */
  function shotTimes(type: 'ranger' | 'guard', seconds: number) {
    const units = createUnits(lcg(7));
    const combat = createCombat(units);
    const armed = units.filter(u => combat.arms.has(u.id));
    setForce(combat, armed, 'lethal'); setStance(combat, armed, 'defensive');
    const me = units.find(u => u.type === type)!, soldier = units.find(u => u.type === 'soldier')!;
    soldier.hp = soldier.maxHp = 1e9;
    orderAttack(combat, [me], soldier);
    const times: number[] = [], shots: ShotEvent[] = [];
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const s of updateCombat(combat, units, DT, lcg(i + 1))) if (s.shooter === me.id) { times.push(i * DT); shots.push(s); }
      updateUnits(units, DT);
    }
    return { times, shots };
  }

  it('the rifle is a 3-round burst, the pistol a single shot', () => {
    expect(WEAPONS.rifle.burst).toBe(3);
    expect(WEAPONS.pistol.burst).toBe(1);
    expect(WEAPONS.baton.burst).toBe(1);
    expect(WEAPONS.rifle.burstGap).toBeLessThan(WEAPONS.rifle.aimTime / 4);
  });

  it('a ranger aims, fires 3 quick shots each with its own roll, then aims again', () => {
    const { times } = shotTimes('ranger', 40);
    expect(times.length).toBeGreaterThanOrEqual(9);
    const w = WEAPONS.rifle;
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    const quick = (g: number) => g < w.burstGap + 0.05;
    for (let i = 0; i + 2 < gaps.length; i += 3) {
      expect(quick(gaps[i])).toBe(true);                         // shot 1 -> 2
      expect(quick(gaps[i + 1])).toBe(true);                     // shot 2 -> 3
      if (i + 2 < gaps.length) expect(gaps[i + 2]).toBeGreaterThan(w.cooldown + w.aimTime - 0.05); // re-aim
    }
  });

  it('a guard still fires one pistol shot per aim', () => {
    const { times } = shotTimes('guard', 40);
    expect(times.length).toBeGreaterThanOrEqual(3);
    const w = WEAPONS.pistol;
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThan(w.cooldown + w.aimTime - 0.05);
  });
});
