import { describe, it, expect } from 'vitest';
import { makeUnit, updateUnits, orderMove, type Unit } from '../src/sim/units';
import { cellCenter, cellOf, laneOk, MAIN_ROAD_MID_X, isRoadCell } from '../src/world/map';
import { findPath, type Pt } from '../src/sim/pathfinding';
import { createTraffic, updateTraffic, spawnCar, finishSearch } from '../src/sim/traffic';
import { createBarrier, updateBarrier, removeBarrier } from '../src/sim/barrier';
import { createRoadGate, updateRoadGate, removeRoadGate } from '../src/sim/roadGate';
import { createCleanup, callCleanup, updateCleanup } from '../src/cleanup/cleanup';
import { createBlood } from '../src/combat/blood';
import { TS, GATE_X0, GATE_X1, WALL_Y0 } from '../src/config';

const DT = 1 / 60;
const MID = MAIN_ROAD_MID_X * TS; // x of the line between the main road's two lanes

/** Sample a path every few px: [x, y, direction] for each sample. */
function samples(path: Pt[], from: Pt) {
  const out: { x: number; y: number; dx: number; dy: number }[] = [];
  let prev = from;
  for (const p of path) {
    const len = Math.hypot(p.x - prev.x, p.y - prev.y), n = Math.ceil(len / 4);
    for (let i = 0; i < n; i++) out.push({ x: prev.x + (p.x - prev.x) * i / n, y: prev.y + (p.y - prev.y) * i / n, dx: (p.x - prev.x) / len, dy: (p.y - prev.y) / len });
    prev = p;
  }
  return out;
}
/** A jeep with a driver at (x, y), heading `h`. */
function jeep(units: Unit[], id: number, x: number, y: number, h: number) {
  const j = makeUnit(id, 'jeep', x, y), d = makeUnit(id + 100, 'ranger', x, y);
  j.heading = h; d.vehicle = j.id; j.crew = [d.id]; units.push(j, d);
  return j;
}
/** Shortest gap between a vehicle's body (a capsule along its heading) and another unit's edge. */
function gap(v: Unit, o: Unit) {
  const c = Math.cos(v.heading), s = Math.sin(v.heading), half = v.r * 0.7;
  const dx = o.x - v.x, dy = o.y - v.y, t = Math.max(-half, Math.min(half, dx * c + dy * s));
  return Math.hypot(dx - c * t, dy - s * t) - v.r - o.r;
}

describe('lanes (right-hand traffic)', () => {
  it('north in the east lane, south in the west lane, east in the south lane, west in the north lane', () => {
    expect(laneOk(MAIN_ROAD_MID_X, 10, 0, -1)).toBe(true);
    expect(laneOk(MAIN_ROAD_MID_X - 1, 10, 0, -1)).toBe(false);
    expect(laneOk(MAIN_ROAD_MID_X - 1, 10, 0, 1)).toBe(true);
    expect(laneOk(MAIN_ROAD_MID_X, 10, 0, 1)).toBe(false);
    expect(laneOk(15, 24, 1, 0)).toBe(true);
    expect(laneOk(15, 23, 1, 0)).toBe(false);
    expect(laneOk(15, 23, -1, 0)).toBe(true);
    expect(laneOk(15, 24, 0, 1)).toBe(true);   // straight across the road
    expect(laneOk(10, 10, 1, 0)).toBe(true);   // off the road
  });

  it('a vehicle path up the main road keeps to the east lane, and down it to the west lane', () => {
    const town = { x: cellCenter(20), y: cellCenter(24) }, north = { x: cellCenter(GATE_X0 + 1), y: cellCenter(3) };
    const check = (from: Pt, to: Pt, wantEast: boolean) => {
      const path = findPath(from.x, from.y, 14, to.x, to.y, 'vehicle')!;
      expect(path).not.toBeNull();
      let along = 0;
      for (const p of samples(path, from)) {
        if (cellOf(p.y) > 21 || cellOf(p.y) < 5 || Math.abs(p.dy) < 0.7 || !isRoadCell(cellOf(p.x), cellOf(p.y))) continue;
        along++;
        if (wantEast) expect(p.x).toBeGreaterThanOrEqual(MID - 2); else expect(p.x).toBeLessThanOrEqual(MID + 2);
      }
      expect(along).toBeGreaterThan(20);
    };
    check(town, north, true);
    check(north, town, false);
  });

  it('along the town road it keeps to the south lane going east and the north lane going west', () => {
    const w = { x: cellCenter(8), y: cellCenter(24) }, e = { x: cellCenter(55), y: cellCenter(23) };
    for (const [from, to, row] of [[w, e, 24], [e, w, 23]] as const) {
      const path = findPath(from.x, from.y, 14, to.x, to.y, 'vehicle')!;
      const along = samples(path, from).filter(p => Math.abs(p.dx) > 0.9 && p.x > cellCenter(12) && p.x < cellCenter(50));
      expect(along.length).toBeGreaterThan(50);
      for (const p of along) expect(cellOf(p.y)).toBe(row);
    }
  });
});

describe('vehicles stop for what is in their way', () => {
  it('waits for someone in the road who does not get out of the way (a ranger under orders)', () => {
    const units: Unit[] = [];
    const y = cellCenter(24), j = jeep(units, 1, cellCenter(10), y, 0);
    const r = makeUnit(2, 'ranger', cellCenter(17), y); units.push(r);
    const spot = { x: r.x, y };
    orderMove([j], cellCenter(30), y);
    let minGap = Infinity, waited = 0;
    for (let i = 0; i < 20 * 60; i++) {
      if (i < 8 * 60) { r.x = spot.x; r.y = spot.y; r.path = [{ x: spot.x + 40, y }]; } // under orders, standing in the lane for 8 s
      updateUnits(units, DT);
      minGap = Math.min(minGap, gap(j, r));
      if (j.waitingFor === r.id && j.speedNow < 1) waited += DT;
    }
    expect(waited).toBeGreaterThan(3);              // it waited ...
    expect(minGap).toBeGreaterThan(-2);             // ... without touching them
    expect(j.x).toBeGreaterThan(cellCenter(29));    // and went on once they moved
  });

  it('a jeep stops behind a car standing in its lane, and drives on when it moves', () => {
    const units: Unit[] = [];
    const y = cellCenter(24), j = jeep(units, 1, cellCenter(10), y, 0);
    const car = makeUnit(2, 'carA', cellCenter(18), y, 'motorist'); car.heading = 0; units.push(car);
    orderMove([j], cellCenter(30), y);
    let closest = Infinity;
    const driver = makeUnit(3, 'travellerA', car.x, car.y, 'motorist'); driver.vehicle = car.id; car.crew = [driver.id]; units.push(driver);
    for (let i = 0; i < 15 * 60; i++) { updateUnits(units, DT); closest = Math.min(closest, car.x - j.x); } // waits as long as it takes
    expect(j.speedNow).toBeLessThan(1);
    expect(j.waitingFor).toBe(car.id);
    expect(closest).toBeGreaterThan(j.r * 1.6 + car.r * 1.6); // bumper to bumper, not overlapping
    expect(j.path.length).toBeGreaterThan(0);                  // still on its way: waiting, not given up
    car.x = cellCenter(50);                                    // the car moves on, well ahead
    for (let i = 0; i < 10 * 60; i++) updateUnits(units, DT);
    expect(j.x).toBeGreaterThan(cellCenter(29));
  });

  it('a person in the road gets out of the way, and it drives on without running them over', () => {
    const units: Unit[] = [];
    const y = cellCenter(24), j = jeep(units, 1, cellCenter(10), y, 0);
    const p = makeUnit(2, 'citizen', cellCenter(17), y, 'citizen'); p.wander = null; units.push(p);
    orderMove([j], cellCenter(30), y);
    let minGap = Infinity;
    for (let i = 0; i < 20 * 60; i++) { updateUnits(units, DT); minGap = Math.min(minGap, gap(j, p)); }
    expect(minGap).toBeGreaterThan(-2);
    expect(Math.abs(p.y - y)).toBeGreaterThan(20);              // stepped out of the lane
    expect(j.x).toBeGreaterThan(cellCenter(29));
    expect(p.hp).toBe(p.maxHp);
  });

  it('the cleanup van crossing to the far side of the wall keeps to its lane and never drives over the queued cars or their staff', () => {
    const barrier = createBarrier(false), gate = createRoadGate(true);
    try {
      const units: Unit[] = [];
      const traffic = createTraffic(units, { checkTime: [6, 6] }, () => 0.3);
      const c = createCleanup(), blood = createBlood();
      const cars: Unit[] = [];
      let spawned = 0;
      const north = { x: cellCenter(40), y: cellCenter(9) };
      expect(callCleanup(c, units, north).ok).toBe(true);
      const van = units.find(u => u.type === 'cleanupVan')!;
      let worst = Infinity, wrongLane = 0, onMain = 0, reachedNorth = false;
      for (let i = 0; i < 120 * 60 && c.jobs.length; i++) {
        if (i % 240 === 0 && spawned < 4 && spawnCar(traffic, units)) { spawned++; cars.splice(0, cars.length, ...units.filter(u => u.role === 'motorist' && u.crew !== undefined && u.type.startsWith('car'))); }
        updateBarrier(barrier, units, DT); updateRoadGate(gate, units, DT);
        updateCleanup(c, units, blood, DT, { barrier, roadGate: gate });
        updateTraffic(traffic, units, barrier, gate, DT);
        for (const c of traffic.cars) if (c.phase === 'search') finishSearch(traffic, c.id); // the player waves each car on
        updateUnits(units, DT);
        if (!units.includes(van) || van.vehicle !== null) continue;
        if (van.y < WALL_Y0 * TS) reachedNorth = true;
        for (const o of units) {           // while it drives (a person who walks into it standing still is on them)
          if (van.speedNow < 1 || o === van || o.vehicle !== null || o.hp <= 0 || o.role === 'service') continue;
          const g = gap(van, o);
          worst = Math.min(worst, g);
        }
        const cx = cellOf(van.x), cy = cellOf(van.y);
        if (cx >= GATE_X0 && cx <= GATE_X1 && cy > 3 && cy < 21 && van.speedNow > 20 && Math.abs(Math.sin(van.heading)) > 0.9) {
          onMain++;
          if (Math.sin(van.heading) < 0 ? van.x < MID - 6 : van.x > MID + 6) wrongLane++;
        }
      }
      expect(spawned).toBeGreaterThan(1);
      expect(reachedNorth).toBe(true);
      expect(c.jobs).toHaveLength(0);                 // and back out again
      expect(onMain).toBeGreaterThan(20);
      expect(wrongLane).toBe(0);
      expect(worst).toBeGreaterThan(-3);              // never on top of a car or a person
    } finally { removeBarrier(barrier); removeRoadGate(gate); }
  });
});
