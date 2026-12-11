import { describe, it, expect } from 'vitest';
import { makeUnit, orderMove, orderMoveFacing, formationSpots, updateUnits, FORMATION, type Unit } from '../src/sim/units';
import { cellCenter } from '../src/world/map';

const DT = 1 / 60;
const run = (units: Unit[], seconds: number) => { for (let i = 0; i < Math.round(seconds / DT); i++) updateUnits(units, DT); };
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** Three rangers on open ground in town, south of the wall. */
const squad = () => [0, 1, 2].map(i => makeUnit(i + 1, 'ranger', cellCenter(40 + i), cellCenter(30), 'player', () => 0.5));

describe('formation spots', () => {
  it('lines up across the facing direction, centred on the target', () => {
    const s = formationSpots(3, 100, 100, 0); // facing east: a north-south line
    expect(s.map(p => p.x)).toEqual([100, 100, 100]);
    expect(s[1].y).toBeCloseTo(100);
    expect(s[2].y - s[0].y).toBeCloseTo(2 * FORMATION.spacing);
    expect(formationSpots(1, 50, 60, 1.2)).toEqual([{ x: 50, y: 60 }]);
  });
});

describe('move and face', () => {
  it('walks the group to the spot and turns everyone to the drag direction', () => {
    const units = squad();
    const ang = -Math.PI / 2; // face north
    const tx = cellCenter(44), ty = cellCenter(34);
    expect(orderMoveFacing(units, tx, ty, ang).length).toBe(3);
    run(units, 12);
    for (const u of units) {
      expect(u.path).toEqual([]);
      expect(angDiff(u.heading, ang)).toBeLessThan(0.05);
      expect(u.face).toBeUndefined();
      expect(Math.hypot(u.x - tx, u.y - ty)).toBeLessThan(FORMATION.spacing * 2 + 20);
    }
    // facing north means the line runs east-west
    const ys = units.map(u => u.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(12);
  });

  it('a plain move order drops any pending facing', () => {
    const [u] = squad();
    orderMoveFacing([u], cellCenter(44), cellCenter(34), 0);
    expect(u.face).toBe(0);
    orderMove([u], cellCenter(42), cellCenter(32));
    expect(u.face).toBeUndefined();
  });
});
