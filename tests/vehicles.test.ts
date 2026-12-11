import { describe, it, expect } from 'vitest';
/** The game starts without jeeps: these tests park two on the town road, where they used to start. */
const PARKED: [number, number][] = [[38, 24], [40, 24]];
import { createUnits, orderMove, orderBoard, orderUnload, updateUnits, brakingLimit, type Unit } from '../src/sim/units';
import { canStand } from '../src/sim/pathfinding';
import { cellCenter } from '../src/world/map';
import { TYPES } from '../src/sim/templates';
import { WALL_Y0 } from '../src/config';

const DT = 1 / 60;
const run = (units: Unit[], seconds: number, each?: (i: number) => void) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) { updateUnits(units, DT); each?.(i); }
};
/** A fresh world with ranger #1 already sitting in the first jeep. */
function crewedJeep() {
  const units = createUnits(undefined, undefined, PARKED);
  const r = units.find(u => u.type === 'ranger')!, j = units.find(u => u.type === 'jeep')!;
  orderBoard([r], j);
  run(units, 15);
  return { units, r, j };
}

describe('vehicle crew', () => {
  it('vehicles start empty and refuse move orders without a driver', () => {
    const units = createUnits(undefined, undefined, PARKED);
    const jeeps = units.filter(u => u.type === 'jeep');
    expect(jeeps.length).toBeGreaterThan(0);
    for (const j of jeeps) { expect(j.crew).toEqual([]); expect(j.engine).toBe('off'); }
    const moved = orderMove(jeeps, cellCenter(48), cellCenter(24));
    expect(moved).toEqual([]);
    const x = jeeps.map(j => [j.x, j.y]);
    run(units, 3);
    jeeps.forEach((j, i) => { expect(j.x).toBe(x[i][0]); expect(j.y).toBe(x[i][1]); expect(j.path).toEqual([]); });
  });

  it('a ranger walks to the jeep, gets in, disappears from the map and hands over the selection', () => {
    const units = createUnits(undefined, undefined, PARKED);
    const r = units.find(u => u.type === 'ranger')!, j = units.find(u => u.type === 'jeep')!;
    r.selected = true;
    expect(orderBoard([r], j)).toBe(1);
    expect(r.boarding).toBe(j.id);
    run(units, 15);
    expect(r.vehicle).toBe(j.id);
    expect(j.crew).toEqual([r.id]);
    expect(r.selected).toBe(false);
    expect(j.selected).toBe(true);
    expect(r.x).toBe(j.x);
  });

  it('only as many people board as there are seats', () => {
    const units = createUnits(Math.random, 4, PARKED);
    const rangers = units.filter(u => u.type === 'ranger'), j = units.find(u => u.type === 'jeep')!;
    j.crew = [901];                                       // one seat already taken
    const free = TYPES.jeep.seats - 1;
    expect(rangers.length).toBeGreaterThan(free);
    expect(orderBoard(rangers, j)).toBe(free);
    run(units, 20);
    expect(j.crew.length).toBe(TYPES.jeep.seats);
    expect(rangers.filter(r => r.vehicle === null).length).toBe(rangers.length - free);
    expect(orderBoard(rangers.filter(r => r.vehicle === null), j)).toBe(0); // full
  });

  it('riders follow the vehicle, ignore move orders, and get out beside it when it stops', () => {
    const { units, r, j } = crewedJeep();
    expect(orderMove([r], cellCenter(10), cellCenter(24))).toEqual([]); // inside: no orders on foot
    orderMove([j], cellCenter(48), cellCenter(24));
    run(units, 12);
    expect(Math.hypot(r.x - j.x, r.y - j.y)).toBe(0);
    j.selected = true;
    expect(orderUnload([j])).toBe(1);
    run(units, 3);
    expect(r.vehicle).toBeNull();
    expect(j.crew).toEqual([]);
    expect(j.engine).toBe('off');
    expect(canStand(r.x, r.y, r.r)).toBe(true);
    const gap = Math.hypot(r.x - j.x, r.y - j.y);
    expect(gap).toBeGreaterThan(j.r);
    expect(gap).toBeLessThan(60);
    expect(r.selected).toBe(true);           // selection goes back to whoever got out
    expect(j.selected).toBe(false);
    expect(orderMove([j], cellCenter(30), cellCenter(24))).toEqual([]); // empty again
  });

  it('unloading a moving vehicle waits for it to roll to a stop', () => {
    const { units, r, j } = crewedJeep();
    orderMove([j], cellCenter(10), cellCenter(24));
    run(units, 5);
    expect(j.speedNow).toBeGreaterThan(40);
    orderUnload([j]);
    updateUnits(units, DT);
    expect(r.vehicle).toBe(j.id); // still inside while braking
    run(units, 4);
    expect(r.vehicle).toBeNull();
  });
});

describe('vehicle driving', () => {
  it('the engine takes a moment to start; it does not move until then and fires a single start event', () => {
    const { units, j } = crewedJeep();
    const x0 = j.x, y0 = j.y;
    orderMove([j], cellCenter(10), cellCenter(24));
    expect(j.engine).toBe('starting');
    let starts = 0, startedAt = -1;
    run(units, 3, i => { if (j.started) { starts++; startedAt = i; } if (j.engine !== 'running') expect(Math.hypot(j.x - x0, j.y - y0)).toBe(0); });
    expect(starts).toBe(1);
    expect(startedAt * DT).toBeGreaterThan(TYPES.jeep.startTime - 0.05);
    expect(startedAt * DT).toBeLessThan(TYPES.jeep.startTime + 0.05);
    expect(j.engine).toBe('running');
    // already running: a new order goes straight away, no second start
    orderMove([j], cellCenter(48), cellCenter(24));
    run(units, 1, () => { if (j.started) starts++; });
    expect(starts).toBe(1);
  });

  it('pulls away slowly, then speeds up, never above top speed or the acceleration limit', () => {
    const { units, j } = crewedJeep();
    orderMove([j], cellCenter(10), cellCenter(24)); // long straight road west
    const speeds: number[] = [];
    run(units, 9, () => speeds.push(j.engine === 'running' ? j.speedNow : -1));
    const v = speeds.filter(s => s >= 0);
    for (let i = 1; i < v.length; i++) expect(v[i] - v[i - 1]).toBeLessThanOrEqual(TYPES.jeep.accel * DT + 1e-6);
    expect(Math.max(...v)).toBeLessThanOrEqual(TYPES.jeep.speed + 1e-6);
    expect(Math.max(...v)).toBeGreaterThan(TYPES.jeep.speed * 0.8); // does get up to speed
    // half a second after the engine catches it is still crawling
    expect(v[Math.round(0.5 / DT)]).toBeLessThan(TYPES.jeep.speed * 0.2);
  });

  it('brakes gradually and stops on its destination', () => {
    const { units, j } = crewedJeep();
    const tx = cellCenter(10), ty = cellCenter(24);
    orderMove([j], tx, ty);
    let prev = 0, worst = 0, last = 0;
    run(units, 20, () => {
      if (j.speedNow === 0 && prev > 0) last = prev;                   // the final settle onto the spot
      else worst = Math.max(worst, prev - j.speedNow);
      prev = j.speedNow;
    });
    expect(worst).toBeLessThanOrEqual(TYPES.jeep.brake * DT + 1e-6); // no hard braking on the way
    expect(last).toBeLessThan(15);                                     // only stops dead from a crawl
    expect(Math.hypot(j.x - tx, j.y - ty)).toBeLessThan(6);
    expect(j.speedNow).toBe(0);
  });

  it('Stop makes it coast to a halt instead of freezing on the spot', () => {
    const { units, j } = crewedJeep();
    orderMove([j], cellCenter(10), cellCenter(24));
    run(units, 4);
    const v0 = j.speedNow, x0 = j.x;
    expect(v0).toBeGreaterThan(60);
    j.path = []; // what the Stop button does
    let t = 0;
    while (j.speedNow > 0 && t < 10) { updateUnits(units, DT); t += DT; }
    expect(t).toBeGreaterThan(v0 / TYPES.jeep.brake - 0.05);  // took the braking time
    expect(Math.abs(j.x - x0)).toBeGreaterThan(v0 * v0 / (2 * TYPES.jeep.brake) * 0.8); // and the braking distance
  });

  it('plans braking: the speed limit drops to zero at the destination', () => {
    const { j } = crewedJeep();
    j.path = [{ x: j.x - 400, y: j.y }];
    expect(brakingLimit(j)).toBeCloseTo(TYPES.jeep.speed, 0);
    j.path = [{ x: j.x - 4, y: j.y }];
    expect(brakingLimit(j)).toBeLessThan(30);
  });

  it('a crewed jeep drives through the border gate without touching walls', () => {
    const { units, j } = crewedJeep();
    orderMove([j], cellCenter(20), cellCenter(6));
    run(units, 40, () => expect(canStand(j.x, j.y, j.r)).toBe(true));
    expect(j.y).toBeLessThan(WALL_Y0 * 32);
    expect(j.path).toEqual([]);
  });
});

describe('vehicle turning', () => {
  it('swings round a right angle briskly once rolling', () => {
    const { units, j } = crewedJeep();                 // parked facing north on the east-west road
    const east = 0; // east, along its own (south) lane: a clean right angle (westbound it would first change lanes)
    orderMove([j], cellCenter(56), cellCenter(24));
    let t = 0;
    while (j.engine !== 'running') { updateUnits(units, DT); t += DT; }
    let turnT = 0;
    while (Math.abs(Math.atan2(Math.sin(j.heading - east), Math.cos(j.heading - east))) > 0.1 && turnT < 5) { updateUnits(units, DT); turnT += DT; }
    expect(turnT).toBeLessThan(0.75); // was ~0.9 s before the faster steering
  });
});

describe('jeep stats', () => {
  it('seats a driver and one passenger, and is a touch slower than before (170 px/s)', () => {
    expect(TYPES.jeep.seats).toBe(2);
    expect(TYPES.jeep.speed).toBeLessThan(170);
    expect(TYPES.jeep.speed).toBeGreaterThan(120);
    expect(TYPES.jeep.speed).toBeGreaterThan(TYPES.ranger.speed * 1.8); // still far quicker than walking
  });
});
