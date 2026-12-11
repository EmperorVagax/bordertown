import { describe, it, expect } from 'vitest';
import { updateUnits, type Unit } from '../src/sim/units';
import { createTraffic, updateTraffic, spawnCar, carSlot, windowSpot, searchLoop, loopLength, decideCar, carById, carStatus,
  STOP_ZONE, GUARD_POST, OFFICER_SEAT, GUARD_SEAT, HUT_DOOR_IN, ALERT_Y, type Traffic, type TrafficEvent } from '../src/sim/traffic';
import { createBarrier, updateBarrier, toggleBarrier, type Barrier } from '../src/sim/barrier';
import { DEFAULT_PAPERS, GAME_DATE } from '../src/sim/papers';
import { DEBUG_ACTIONS } from '../src/debug/actions';
import { createEconomy } from '../src/economy/economy';
import { createCheckpoint } from '../src/sim/checkpoint';
import { TS, BARRIER_Y, H, HUT_X, HUT_Y, CAR_STOP_Y } from '../src/config';
import { isBlockedCell } from '../src/world/map';
import { TYPES } from '../src/sim/templates';

const DT = 1 / 60;
const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

function setup(open = true) {
  const units: Unit[] = [];
  const t = createTraffic(units, { checkTime: [2, 2] }, lcg(7));
  const barrier = createBarrier(open);
  return { units, t, barrier };
}
/** Step the road until `until` is true (or the time runs out); returns every event seen. */
function run(units: Unit[], t: Traffic, barrier: Barrier, seconds: number, until?: () => boolean, each?: () => void) {
  const events: TrafficEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    updateBarrier(barrier, units, DT);
    events.push(...updateTraffic(t, units, barrier, DT));
    updateUnits(units, DT);
    each?.();
    if (until?.()) break;
  }
  return events;
}
const unit = (units: Unit[], id: number) => units.find(u => u.id === id)!;
const inZone = (u: Unit) => u.x > STOP_ZONE.x0 && u.x < STOP_ZONE.x1 && u.y > STOP_ZONE.y0 && u.y < STOP_ZONE.y1;

describe('road checkpoint staff', () => {
  it('the officer and the customs guard sit in their hut while the road is quiet', () => {
    const { units, t, barrier } = setup();
    run(units, t, barrier, 5);
    expect(unit(units, t.officerId)).toMatchObject({ x: OFFICER_SEAT.x, y: OFFICER_SEAT.y, role: 'officer' });
    expect(unit(units, t.guardId)).toMatchObject({ x: GUARD_SEAT.x, y: GUARD_SEAT.y, role: 'officer' });
    expect(t.officerNav.hut).toBe('in');
    // the hut keeps cars out, but not its staff
    expect(isBlockedCell(HUT_X, HUT_Y, 'vehicle')).toBe(true);
    expect(isBlockedCell(HUT_X, HUT_Y, 'foot')).toBe(false);
  });

  it('they come out when a car is about halfway down, stand ready, and only start once it has stopped', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    const car = unit(units, c.id), gd = unit(units, t.guardId);
    let leftAt = -1;
    run(units, t, barrier, 30, () => t.officerNav.hut !== 'in', () => { leftAt = car.y; });
    expect(leftAt).toBeGreaterThanOrEqual(ALERT_Y - 20);
    expect(leftAt).toBeLessThan(CAR_STOP_Y);
    run(units, t, barrier, 30, () => c.phase !== 'approach', () => {
      expect(c.driver.checkT).toBe(0); // nobody reads papers while the car is still moving
    });
    expect(c.phase).toBe('papers');
    expect(t.officerNav.hut).toBe('out');
    expect(t.guardNav.hut).toBe('out');
    run(units, t, barrier, 2);
    expect(Math.hypot(gd.x - GUARD_POST.x, gd.y - GUARD_POST.y)).toBeLessThan(8); // standing ready for the search
  });

  it('once the road is clear again they walk back in through the door and sit down', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, barrier, 120, () => c.phase === 'leaving');
    const off = unit(units, t.officerId);
    const path: { x: number; y: number }[] = [];
    run(units, t, barrier, 20, () => t.officerNav.hut === 'in' && t.guardNav.hut === 'in', () => path.push({ x: off.x, y: off.y }));
    expect(t.officerNav.hut).toBe('in');
    expect(Math.hypot(off.x - OFFICER_SEAT.x, off.y - OFFICER_SEAT.y)).toBeLessThan(4);
    // he crossed the hut's west wall only at the doorway
    const wallX = HUT_X * TS;
    for (let i = 1; i < path.length; i++) if ((path[i - 1].x - wallX) * (path[i].x - wallX) <= 0)
      expect(Math.abs(path[i].y - HUT_DOOR_IN.y)).toBeLessThan(11);
  });
});

describe('cars at the checkpoint', () => {
  it('a car drives in with a driver at the wheel and stops in the stopping zone, north of the barrier', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    const car = unit(units, c.id), driver = unit(units, c.driverId);
    expect(car.crew).toEqual([driver.id]);
    expect(driver.vehicle).toBe(car.id);
    run(units, t, barrier, 40, () => c.phase !== 'approach');
    expect(c.phase).toBe('papers');
    expect(inZone(car)).toBe(true);
    expect(car.speedNow).toBeLessThan(1);
    expect(car.y + car.r).toBeLessThan(BARRIER_Y * TS);
  });

  it('drives with jeep physics: the engine starts first, then it speeds up gradually', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    const car = unit(units, c.id);
    run(units, t, barrier, 0.1);
    expect(car.engine).toBe('starting');
    expect(car.speedNow).toBe(0);
    const speeds: number[] = [];
    run(units, t, barrier, 4, undefined, () => speeds.push(car.speedNow));
    const max = Math.max(...speeds);
    expect(max).toBeGreaterThan(20);
    for (let i = 1; i < speeds.length; i++) expect(speeds[i] - speeds[i - 1]).toBeLessThanOrEqual(TYPES[car.type].accel * DT + 1e-6);
  });

  it('the officer walks to the driver\'s window and reads the papers, with the same progress as on foot', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, barrier, 40, () => c.driver.checkT > 0);
    const off = unit(units, t.officerId), car = unit(units, c.id);
    const w = windowSpot(car);
    expect(Math.hypot(off.x - w.x, off.y - w.y)).toBeLessThan(8);
    expect(off.x).toBeGreaterThan(car.x); // the driver's side of a southbound car
    expect(c.driver.stage).toBe('checking');
    const seen: number[] = [];
    run(units, t, barrier, 10, () => c.phase !== 'papers', () => seen.push(c.driver.seen));
    expect(seen.every((s, i) => i === 0 || s >= seen[i - 1])).toBe(true);
    expect(c.driver.seen).toBe(1);
    expect(c.phase).toBe('search');
  });

  it('the guard walks once round the car with the mirror; the loop is the progress, 0 to 1', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, barrier, 60, () => c.phase === 'search');
    const car = unit(units, c.id), guard = unit(units, t.guardId);
    const k: number[] = [];
    const angles: number[] = [];
    run(units, t, barrier, 40, () => c.phase !== 'search', () => {
      k.push(c.search);
      if (c.search > 0) angles.push(Math.atan2(guard.y - car.y, guard.x - car.x));
    });
    expect(k.every((v, i) => i === 0 || v >= k[i - 1])).toBe(true);
    expect(c.search).toBe(1);
    // he went all the way round: the angle around the car swept a full turn
    let swept = 0;
    for (let i = 1; i < angles.length; i++) { let d = angles[i] - angles[i - 1]; d = Math.atan2(Math.sin(d), Math.cos(d)); swept += d; }
    expect(Math.abs(swept)).toBeGreaterThan(Math.PI * 1.8);
    // and never bumped into it
    expect(searchLoop(car).every(p => Math.hypot(p.x - car.x, p.y - car.y) > car.r + guard.r)).toBe(true);
  });

  it('once searched, the car drives through into town and off the map', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    const ev = run(units, t, barrier, 120, () => t.gone.has(c.id));
    expect(ev.filter(e => e.carId === c.id).map(e => e.kind)).toEqual(['papersChecked', 'searched', 'passed']);
    expect(units.find(u => u.id === c.id || u.id === c.driverId)).toBeUndefined();
    expect(t.passed).toBe(1);
    expect(carById(t, c.id)!.driver.outcome).toBe('admitted');
    expect(carStatus(carById(t, c.id)!).text).toMatch(/Halvik/);
  });

  it('with the barrier down, a cleared car waits in the stopping zone until the player opens it', () => {
    const { units, t, barrier } = setup(false);
    const a = spawnCar(t, units)!;
    run(units, t, barrier, 60, () => a.phase === 'release');
    const b = spawnCar(t, units)!;
    run(units, t, barrier, 30);
    expect(barrier.open).toBe(false); // nobody but the player touches it
    expect(a.phase).toBe('release');
    expect(carStatus(a).text).toMatch(/waiting for the barrier/);
    expect(inZone(unit(units, a.id))).toBe(true);
    expect(b.phase).toBe('approach'); // queued behind
    expect(t.passed).toBe(0);
    toggleBarrier(barrier, units);
    run(units, t, barrier, 60, () => t.gone.has(a.id));
    expect(t.gone.has(a.id)).toBe(true);
    expect(barrier.open).toBe(true); // stays up: not lowered behind the car
    expect(t.passed).toBe(1);
  });

  it('if the barrier comes down before a cleared car is through, it stops and waits again', () => {
    const { units, t, barrier } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, barrier, 60, () => c.phase === 'leaving');
    expect(toggleBarrier(barrier, units)).toBe('closing');
    run(units, t, barrier, 5);
    expect(c.phase).toBe('release');
    expect(unit(units, c.id).y + unit(units, c.id).r).toBeLessThan(BARRIER_Y * TS);
    toggleBarrier(barrier, units);
    const ev = run(units, t, barrier, 60, () => t.gone.has(c.id));
    expect(t.gone.has(c.id)).toBe(true);
    expect(t.passed).toBe(1);
    expect(ev.filter(e => e.kind === 'passed')).toHaveLength(0); // counted once, when first let through
  });

  it('cars queue behind each other and are dealt with one at a time', () => {
    const { units, t, barrier } = setup();
    const a = spawnCar(t, units)!;
    run(units, t, barrier, 3);
    const b = spawnCar(t, units)!;
    run(units, t, barrier, 25, () => a.phase === 'search');
    expect(b.phase).toBe('approach');
    const cb = unit(units, b.id), s1 = carSlot(1);
    run(units, t, barrier, 8);
    expect(Math.hypot(cb.x - s1.x, cb.y - s1.y)).toBeLessThan(12);
    run(units, t, barrier, 200, () => t.gone.has(b.id));
    expect(t.passed).toBe(2);
    expect(cb.y).toBeGreaterThan((H - 3) * TS);
  });

  it('a new car never reuses the id of one that has left (sprites and the info panel go by id)', () => {
    const { units, t, barrier } = setup();
    const a = spawnCar(t, units)!;
    run(units, t, barrier, 120, () => t.gone.has(a.id));
    const b = spawnCar(t, units)!;
    expect(b.id).toBeGreaterThan(a.driverId);
    expect(b.driverId).toBeGreaterThan(b.id);
  });

  it('the road queue has a limit', () => {
    const { units, t } = setup();
    let n = 0;
    for (let i = 0; i < 6; i++) { if (spawnCar(t, units)) n++; for (const u of units) u.y += 80; } // shove them clear of the spawn
    expect(n).toBe(t.opts.maxCars);
  });

  it('decideCar is the hook for refusing cars: for now every car is let through, even on bad papers', () => {
    const { units, t } = setup();
    const c = spawnCar(t, units)!;
    expect(c.driver.identity.passport.expires >= GAME_DATE).toBe(true); // drivers carry valid papers
    c.driver.identity.passport.expires = '1980-01-01';
    const v = decideCar(c, GAME_DATE);
    expect(v.admit).toBe(true);
    expect(v.reasons.length).toBeGreaterThan(0);
    expect(DEFAULT_PAPERS.expiredChance).toBeGreaterThan(0); // only drivers are spared, not walkers
  });

  it('the debug menu has a Vehicle spawn', () => {
    const { units, t } = setup();
    const act = DEBUG_ACTIONS.find(a => a.id === 'spawn:car')!;
    expect(act.group).toBe('Spawn');
    act.run({ economy: createEconomy(), checkpoint: createCheckpoint(units), traffic: t, units });
    expect(t.cars).toHaveLength(1);
    expect(loopLength(searchLoop(unit(units, t.cars[0].id)))).toBeGreaterThan(200);
  });
});
