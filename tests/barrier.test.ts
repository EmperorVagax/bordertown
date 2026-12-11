import { describe, it, expect, afterEach } from 'vitest';
/** The game starts without jeeps: these tests park two on the town road, where they used to start. */
const PARKED: [number, number][] = [[38, 24], [40, 24]];
import { createUnits, orderMove, orderBoard, updateUnits, type Unit } from '../src/sim/units';
import { createBarrier, toggleBarrier, reach, updateBarrier, removeBarrier, hitBarrier, vehicleInGate, PIVOT, ARM_LEN, SWING_TIME, type Barrier } from '../src/sim/barrier';
import { findPath, canStand } from '../src/sim/pathfinding';
import { cellCenter, isBlockedCell } from '../src/world/map';
import { TS, GATE_X0, GATE_X1, WALL_Y0, WALL_Y1, FOOT_X, BARRIER_Y } from '../src/config';

const DT = 1 / 60;
const seeded = (s = 5) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
let barrier: Barrier | null = null;
afterEach(() => { if (barrier) removeBarrier(barrier); barrier = null; });

function world() {
  const units = createUnits(seeded(), undefined, PARKED).filter(u => u.role !== 'citizen');
  const r = units.find(u => u.type === 'ranger')!, j = units.find(u => u.type === 'jeep')!;
  return { units, r, j };
}
const run = (units: Unit[], b: Barrier | null, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) { if (b) updateBarrier(b, units, DT); updateUnits(units, DT); }
};
function crewed() {
  const w = world();
  orderBoard([w.r], w.j);
  run(w.units, barrier, 15);
  expect(w.j.crew).toEqual([w.r.id]);
  return w;
}
const north = { x: cellCenter(32), y: cellCenter(WALL_Y0 - 6) };
const gateMid = { x: (GATE_X0 + GATE_X1 + 1) * TS / 2, y: BARRIER_Y * TS + TS / 2 };

describe('road barrier', () => {
  it('starts up: vehicles drive through the gate', () => {
    barrier = createBarrier(true);
    const { units, j } = crewed();
    orderMove([j], north.x, north.y);
    run(units, barrier, 20);
    expect(j.y).toBeLessThan(WALL_Y0 * TS);
  });

  it('down: stops vehicles, but people on foot still walk through the gate', () => {
    barrier = createBarrier(false);
    expect(findPath(cellCenter(32), cellCenter(24), 14, north.x, north.y, 'vehicle')).toBeNull();
    expect(findPath(cellCenter(32), cellCenter(24), 9, north.x, north.y, 'foot')).not.toBeNull();
    for (let x = GATE_X0; x <= GATE_X1; x++) {
      expect(isBlockedCell(x, BARRIER_Y, 'vehicle')).toBe(true);
      expect(isBlockedCell(x, BARRIER_Y, 'foot')).toBe(false);
    }
    const { units, j, r } = crewed();
    orderMove([j], north.x, north.y);
    run(units, barrier, 15);
    expect(j.y).toBeGreaterThan((WALL_Y1 + 1) * TS - 1); // never got past the wall
    expect(canStand(j.x, j.y, j.r, 'vehicle')).toBe(true);
    void r;
  });

  it('a jeep can never squeeze through the footpath gap instead', () => {
    expect(isBlockedCell(FOOT_X, WALL_Y0, 'vehicle')).toBe(true);
    expect(isBlockedCell(FOOT_X, WALL_Y0, 'foot')).toBe(false);
  });

  it('lowering it while a jeep drives for the gate makes the jeep stop short', () => {
    barrier = createBarrier(true);
    const { units, j } = crewed();
    orderMove([j], north.x, north.y);
    run(units, barrier, 0.3);                  // engine catching, not in the gate yet
    expect(vehicleInGate(units)).toBeNull();
    expect(toggleBarrier(barrier, units)).toBe('closing');
    run(units, barrier, 15);
    expect(j.y).toBeGreaterThan((WALL_Y1 + 1) * TS - 1);
  });

  it('will not come down on a vehicle standing in the gate', () => {
    barrier = createBarrier(true);
    const { units, j } = crewed();
    j.x = gateMid.x; j.y = gateMid.y;
    expect(toggleBarrier(barrier, units)).toBe('blocked');
    expect(barrier.open).toBe(true);
    expect(isBlockedCell(GATE_X0, BARRIER_Y, 'vehicle')).toBe(false);
  });

  it('swings up over about a second and only opens the road once fully up', () => {
    barrier = createBarrier(false);
    const units: Unit[] = [];
    expect(toggleBarrier(barrier, units)).toBe('opening');
    run(units, barrier, SWING_TIME / 2);
    expect(barrier.k).toBeGreaterThan(0.3);
    expect(barrier.k).toBeLessThan(0.7);
    expect(isBlockedCell(GATE_X0, BARRIER_Y, 'vehicle')).toBe(true);
    run(units, barrier, SWING_TIME);
    expect(barrier.k).toBe(1);
    expect(reach(barrier)).toBeLessThan(ARM_LEN / 4); // looks short from above once raised
    expect(isBlockedCell(GATE_X0, BARRIER_Y, 'vehicle')).toBe(false);
  });

  it('can be tapped on its arm or post', () => {
    barrier = createBarrier(false);
    expect(hitBarrier(barrier, PIVOT.x, PIVOT.y, 0)).toBe(true);
    expect(hitBarrier(barrier, PIVOT.x + ARM_LEN * 0.6, PIVOT.y + 2, 0)).toBe(true);
    expect(hitBarrier(barrier, PIVOT.x + ARM_LEN * 0.6, PIVOT.y + 30, 6)).toBe(false);
    barrier.open = true; barrier.k = 1; // up: only the post and a stub remain to tap
    expect(hitBarrier(barrier, PIVOT.x, PIVOT.y, 0)).toBe(true);
    expect(hitBarrier(barrier, PIVOT.x + ARM_LEN * 0.6, PIVOT.y, 4)).toBe(false);
  });
});
