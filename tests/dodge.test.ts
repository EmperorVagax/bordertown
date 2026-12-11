import { describe, it, expect } from 'vitest';
import { makeUnit, updateUnits, dodgeVehicles, type Unit } from '../src/sim/units';
import { findPath } from '../src/sim/pathfinding';
import { cellCenter } from '../src/world/map';
import { TS, CAR_LANE_X } from '../src/config';

const DT = 1 / 60;
/** A crewed car at the top of the west lane, driving south down the road to row `toRow`. */
function car(units: Unit[], toRow = 13): Unit {
  const c = makeUnit(1, 'carA', CAR_LANE_X, cellCenter(1), 'motorist');
  c.heading = Math.PI / 2;
  const d = makeUnit(2, 'travellerA', c.x, c.y, 'motorist');
  d.vehicle = c.id; c.crew = [d.id];
  c.path = findPath(c.x, c.y, c.r, CAR_LANE_X, cellCenter(toRow), 'vehicle')!;
  c.engine = 'starting';
  units.push(c, d);
  return c;
}
const run = (units: Unit[], seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) { updateUnits(units, DT); each?.(); }
};

describe('people get out of the way of cars', () => {
  it('someone standing in the lane steps aside before the car reaches them, and the car drives on', () => {
    const units: Unit[] = [];
    const c = car(units);
    const p = makeUnit(3, 'travellerA', CAR_LANE_X + 4, cellCenter(8), 'traveller');
    units.push(p);
    let closest = Infinity;
    run(units, 12, () => { closest = Math.min(closest, Math.hypot(c.x - p.x, c.y - p.y)); });
    expect(closest).toBeGreaterThan(c.r + p.r);          // never touched
    expect(Math.abs(p.x - CAR_LANE_X)).toBeGreaterThan(c.r + p.r); // off the car's line
    expect(Math.abs(c.y - cellCenter(13))).toBeLessThan(4);        // the car got where it was going
  });

  it('a walker crossing in front of the car still gets where they were going', () => {
    const units: Unit[] = [];
    const c = car(units);
    const p = makeUnit(3, 'travellerA', CAR_LANE_X, cellCenter(9), 'traveller');
    const goal = { x: CAR_LANE_X + 2 * TS, y: cellCenter(5) };
    p.path = [goal];
    units.push(p);
    run(units, 15);
    expect(Math.hypot(p.x - goal.x, p.y - goal.y)).toBeLessThan(4);
    expect(c.path.length).toBe(0);
  });

  it('the player\'s own units under orders keep going; idle ones (and townsfolk on the move) step aside', () => {
    const units: Unit[] = [];
    const c = car(units);
    c.speedNow = 80;                                    // coming down the lane
    const at = (id: number, role: 'player' | 'traveller', dx: number, row: number, path: boolean) => {
      const u = makeUnit(id, role === 'player' ? 'ranger' : 'travellerA', CAR_LANE_X + dx, cellCenter(row), role);
      if (path) u.path = [{ x: u.x + 200, y: u.y }];
      units.push(u);
      return { u, x: u.x };
    };
    const ordered = at(3, 'player', -6, 3, true), idle = at(4, 'player', 6, 3, false), walker = at(5, 'traveller', -6, 4, true);
    const far = at(6, 'traveller', 0, 12, false);       // well out of reach for now
    for (let i = 0; i < 10; i++) dodgeVehicles(units, DT);
    expect(ordered.u.x).toBe(ordered.x);
    expect(idle.u.x).toBeGreaterThan(idle.x + 2);       // east of the car's line: steps further east
    expect(walker.u.x).toBeLessThan(walker.x - 2);      // west of it: steps west
    expect(far.u.x).toBe(far.x);
  });
});
