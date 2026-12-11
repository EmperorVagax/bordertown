import { describe, it, expect } from 'vitest';
/** The game starts without jeeps: these tests park two on the town road, where they used to start. */
const PARKED: [number, number][] = [[38, 24], [40, 24]];
import { createUnits, orderMove, orderBoard, updateUnits, isControllable, type Unit } from '../src/sim/units';
import { canStand } from '../src/sim/pathfinding';
import { TOWN, CITIZEN_SPAWNS, inTown, pickStroll } from '../src/sim/citizens';
import { cellCenter, world } from '../src/world/map';
import { TS, WALL_Y1 } from '../src/config';
import { TYPES } from '../src/sim/templates';

const DT = 1 / 60;
/** Seeded PRNG so runs are repeatable. */
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const run = (units: Unit[], seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) { updateUnits(units, DT); each?.(); }
};
const citizensOf = (units: Unit[]) => units.filter(u => u.type === 'citizen');

describe('building labels', () => {
  it('only Ranger HQ shows its name on the map', () => {
    const shown = world.buildings.filter(b => b.label && b.showLabel).map(b => b.label);
    expect(shown).toEqual(['Ranger HQ']);
  });
});

describe('wandering citizens', () => {
  it('a few citizens spawn on standable ground inside the town, well south of the border', () => {
    const cs = citizensOf(createUnits(undefined, undefined, PARKED));
    expect(cs.length).toBe(CITIZEN_SPAWNS.length);
    expect(cs.length).toBeGreaterThanOrEqual(3);
    expect(TOWN.y0).toBeGreaterThan(WALL_Y1 + 4);
    for (const c of cs) {
      expect(canStand(c.x, c.y, c.r)).toBe(true);
      expect(inTown(c.x, c.y)).toBe(true);
      expect(c.wander).not.toBeNull();
    }
  });

  it('citizens are not controllable: move and board orders skip them', () => {
    const units = createUnits(undefined, undefined, PARKED);
    const cs = citizensOf(units);
    cs.forEach(c => expect(isControllable(c)).toBe(false));
    expect(orderMove(cs, cellCenter(30), cellCenter(24))).toEqual([]);
    expect(orderBoard(cs, units.find(u => u.type === 'jeep')!)).toBe(0);
    units.filter(u => u.type !== 'citizen' && u.type !== 'soldier').forEach(u => expect(isControllable(u)).toBe(true));
  });

  it('a stroll target is a short walkable path that stays in town', () => {
    const rnd = lcg(7);
    for (const [cx, cy] of CITIZEN_SPAWNS) for (let i = 0; i < 10; i++) {
      const p = pickStroll(cellCenter(cx), cellCenter(cy), 9, rnd);
      if (!p) continue;
      const end = p[p.length - 1];
      expect(canStand(end.x, end.y, 9)).toBe(true);
      expect(Math.hypot(end.x - cellCenter(cx), end.y - cellCenter(cy))).toBeLessThanOrEqual(5 * TS + 1);
      p.forEach(q => expect(inTown(q.x, q.y)).toBe(true));
    }
  });

  it('over two minutes citizens walk around, pause in between, and never leave town', () => {
    const units = createUnits(lcg(42), undefined, PARKED);
    const cs = citizensOf(units);
    const travelled = cs.map(() => 0);
    const idleTicks = cs.map(() => 0);
    let prev = cs.map(c => ({ x: c.x, y: c.y }));
    run(units, 120, () => {
      cs.forEach((c, i) => {
        // strolls stay inside; a parked jeep at the town's top edge can shove someone a few px over the line,
        // and they walk back in, so allow up to a body radius
        expect(inTown(c.x, c.y, -c.r)).toBe(true);
        expect(canStand(c.x, c.y, c.r)).toBe(true);
        const d = Math.hypot(c.x - prev[i].x, c.y - prev[i].y);
        travelled[i] += d;
        if (!c.path.length) idleTicks[i]++;
      });
      prev = cs.map(c => ({ x: c.x, y: c.y }));
    });
    cs.forEach((c, i) => {
      expect(travelled[i]).toBeGreaterThan(3 * TS);            // they actually stroll
      expect(idleTicks[i] * DT).toBeGreaterThan(10);            // ...and stand around between strolls
      expect(c.vehicle).toBeNull();
    });
  });

  it('citizens walk slower than rangers and kick up dust like any person', () => {
    expect(TYPES.citizen.speed).toBeLessThan(TYPES.ranger.speed);
    expect(TYPES.citizen.dust).toBe(true);
    expect(TYPES.citizen.sprite.kind).toBe('person');
  });

  it('rangers still reach a spot in town with citizens wandering about', () => {
    const units = createUnits(lcg(3), undefined, PARKED);
    const r = units.find(u => u.type === 'ranger')!;
    orderMove([r], cellCenter(31), cellCenter(30));
    run(units, 20);
    expect(Math.hypot(r.x - cellCenter(31), r.y - cellCenter(30))).toBeLessThan(TS);
  });
});

describe('stroll in open ground', () => {
  it('a straight walk with nothing in the way counts as a stroll (single-point path)', () => {
    // the north-south road in town is open ground: every stroll from there is one straight leg
    const x = cellCenter(32), y = cellCenter(33);
    const rnd = lcg(5);
    let found = 0;
    for (let i = 0; i < 20; i++) if (pickStroll(x, y, 9, rnd)) found++;
    expect(found).toBeGreaterThan(10);
  });
});
