import { describe, it, expect } from 'vitest';
import { world } from '../src/world/map';
import { createUnits } from '../src/sim/units';
import { createEconomy } from '../src/economy/economy';
import { createTown, lotAt, lotCenter, buildGarage, buyJeep, garageBlocked, jeepBlocked, PRICES_TOWN } from '../src/town/lots';
import { TS } from '../src/config';

describe('town in ruins', () => {
  it('every town building is a ruin except Ranger HQ, the prison, the guard houses and one apartment block', () => {
    const kinds = world.buildings.map(b => b.kind ?? b.label);
    expect(kinds.filter(k => k === 'apartment')).toHaveLength(1);
    expect(kinds).toContain('Ranger HQ');
    expect(kinds).toContain('Prison');
    expect(kinds.filter(k => k === 'Guard')).toHaveLength(2);
    expect(kinds.filter(k => k === 'ruin').length).toBe(world.buildings.length - 5);
  });

  it('the game starts without jeeps', () => {
    expect(createUnits().some(u => u.type === 'jeep')).toBe(false);
  });

  it('a tap on a ruin finds its lot', () => {
    const town = createTown(), lot = town.lots[0], c = lotCenter(lot);
    expect(lotAt(town, c.x, c.y)).toBe(lot);
    expect(lotAt(town, 0, 0)).toBeNull();
  });
});

describe('garages and jeeps', () => {
  it('building a garage costs $100 and needs the money', () => {
    const lot = createTown().lots[0], poor = createEconomy(99);
    expect(garageBlocked(poor, lot)).toMatch(/\$100/);
    expect(buildGarage(poor, lot)).toMatch(/Not enough/);
    expect(lot.garage).toBe(false);
    const eco = createEconomy(120);
    buildGarage(eco, lot);
    expect(lot.garage).toBe(true);
    expect(eco.funds).toBe(20);
    expect(eco.ledger[eco.ledger.length - 1]).toMatchObject({ amount: -PRICES_TOWN.garage, reason: 'purchase' });
    expect(garageBlocked(eco, lot)).toBeTruthy(); // can't build twice
  });

  it('a jeep costs $150, needs a garage, and parks on open ground next to it', () => {
    const units = createUnits(), lot = createTown().lots[0], eco = createEconomy(1000);
    expect(jeepBlocked(eco, lot, units)).toMatch(/garage first/);
    buildGarage(eco, lot);
    const { jeep } = buyJeep(eco, lot, units);
    expect(jeep).not.toBeNull();
    expect(units).toContain(jeep);
    expect(eco.funds).toBe(1000 - 100 - 150);
    expect(new Set(units.map(u => u.id)).size).toBe(units.length);
    const c = lotCenter(lot);
    expect(Math.hypot(jeep!.x - c.x, jeep!.y - c.y)).toBeLessThan(6 * TS);
    expect(lotAt({ lots: [lot] }, jeep!.x, jeep!.y)).toBeNull(); // outside the walls
    // a second one parks somewhere else, not on top of the first
    const second = buyJeep(eco, lot, units).jeep!;
    expect(Math.hypot(second.x - jeep!.x, second.y - jeep!.y)).toBeGreaterThan(jeep!.r * 2);
  });

  it('no jeep without the money', () => {
    const units = createUnits(), lot = createTown().lots[0], eco = createEconomy(100);
    buildGarage(eco, lot);
    expect(buyJeep(eco, lot, units).jeep).toBeNull();
    expect(units.some(u => u.type === 'jeep')).toBe(false);
  });
});

describe('ruins and the prison', () => {
  it('no ruin overlaps another building', () => {
    const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const r of world.buildings.filter(b => b.kind === 'ruin'))
      for (const o of world.buildings) if (o !== r) expect(overlap(r, o)).toBe(false);
  });
});
