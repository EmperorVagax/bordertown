import { createClimbers } from '../src/sim/climbers';
import { describe, it, expect, afterEach } from 'vitest';
import { updateUnits, makeUnit, nextId, orderMove, type Unit } from '../src/sim/units';
import { createTraffic, updateTraffic, spawnCar, carSlot, windowSpot, searchLoop, loopLength, decideCar, carById, carStatus,
  STOP_ZONE, GUARD_POST, DEFAULT_TRAFFIC, OFFICER_SEAT, GUARD_SEAT, HUT_DOOR_IN, ALERT_Y, type Traffic, type TrafficEvent } from '../src/sim/traffic';
import { createBarrier, updateBarrier, removeBarrier, type Barrier } from '../src/sim/barrier';
import { createRoadGate, updateRoadGate, toggleRoadGate, removeRoadGate, type RoadGate } from '../src/sim/roadGate';
import { DEFAULT_PAPERS, GAME_DATE } from '../src/sim/papers';
import { DEBUG_ACTIONS } from '../src/debug/actions';
import { createEconomy } from '../src/economy/economy';
import { carAdmitted, contrabandSeized, smugglerThrough, PRICES } from '../src/economy/income';
import { createCheckpoint, DEFAULT_OPTIONS } from '../src/sim/checkpoint';
import { TS, BARRIER_Y, H, HUT_X, HUT_Y, CAR_STOP_Y, CAR_LANE_X, SLIDE_Y } from '../src/config';
import { isBlockedCell } from '../src/world/map';
import { findPath } from '../src/sim/pathfinding';
import { TYPES } from '../src/sim/templates';

const DT = 1 / 60;
const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

/** The road as the game sets it up: the automatic boom (down) and the player's sliding gate. */
interface Road { barrier: Barrier; gate: RoadGate }
let road: Road | null = null;
afterEach(() => { if (road) { removeBarrier(road.barrier); removeRoadGate(road.gate); } road = null; });
function setup(gateOpen = true) {
  const units: Unit[] = [];
  const t = createTraffic(units, { checkTime: [2, 2], spawnEvery: null }, lcg(7));
  road = { barrier: createBarrier(false, false), gate: createRoadGate(gateOpen) };
  return { units, t, road };
}
/** Step the road until `until` is true (or the time runs out); returns every event seen. */
function run(units: Unit[], t: Traffic, r: Road, seconds: number, until?: () => boolean, each?: () => void) {
  const events: TrafficEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    updateBarrier(r.barrier, units, DT);
    updateRoadGate(r.gate, units, DT);
    events.push(...updateTraffic(t, units, r.barrier, r.gate, DT));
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
    const { units, t, road } = setup();
    run(units, t, road, 5);
    expect(unit(units, t.officerId)).toMatchObject({ x: OFFICER_SEAT.x, y: OFFICER_SEAT.y, role: 'officer' });
    expect(unit(units, t.guardId)).toMatchObject({ x: GUARD_SEAT.x, y: GUARD_SEAT.y, role: 'officer' });
    expect(t.officerNav.hut).toBe('in');
    // the hut keeps cars out, but not its staff
    expect(isBlockedCell(HUT_X, HUT_Y, 'vehicle')).toBe(true);
    expect(isBlockedCell(HUT_X, HUT_Y, 'foot')).toBe(false);
  });

  it('they come out when a car is about halfway down, stand ready, and only start once it has stopped', () => {
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    const car = unit(units, c.id), gd = unit(units, t.guardId);
    let leftAt = -1;
    run(units, t, road, 30, () => t.officerNav.hut !== 'in', () => { leftAt = car.y; });
    expect(leftAt).toBeGreaterThanOrEqual(ALERT_Y - 20);
    expect(leftAt).toBeLessThan(CAR_STOP_Y);
    run(units, t, road, 30, () => c.phase !== 'approach', () => {
      expect(c.driver.checkT).toBe(0); // nobody reads papers while the car is still moving
    });
    expect(c.phase).toBe('papers');
    expect(t.officerNav.hut).toBe('out');
    expect(t.guardNav.hut).toBe('out');
    run(units, t, road, 3);
    expect(Math.hypot(gd.x - GUARD_POST.x, gd.y - GUARD_POST.y)).toBeLessThan(8); // standing ready for the search
  });

  it('once the road is clear again they walk back in through the door and sit down', () => {
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, road, 120, () => c.phase === 'leaving');
    const off = unit(units, t.officerId);
    const path: { x: number; y: number }[] = [];
    run(units, t, road, 20, () => t.officerNav.hut === 'in' && t.guardNav.hut === 'in', () => path.push({ x: off.x, y: off.y }));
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
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    const car = unit(units, c.id), driver = unit(units, c.driverId);
    expect(car.crew).toEqual([driver.id]);
    expect(driver.vehicle).toBe(car.id);
    run(units, t, road, 40, () => c.phase !== 'approach');
    expect(c.phase).toBe('papers');
    expect(inZone(car)).toBe(true);
    expect(car.speedNow).toBeLessThan(1);
    expect(car.y + car.r).toBeLessThan(BARRIER_Y * TS);
  });

  it('drives with jeep physics: the engine starts first, then it speeds up gradually', () => {
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    const car = unit(units, c.id);
    run(units, t, road, 0.1);
    expect(car.engine).toBe('starting');
    expect(car.speedNow).toBe(0);
    const speeds: number[] = [];
    run(units, t, road, 4, undefined, () => speeds.push(car.speedNow));
    const max = Math.max(...speeds);
    expect(max).toBeGreaterThan(20);
    for (let i = 1; i < speeds.length; i++) expect(speeds[i] - speeds[i - 1]).toBeLessThanOrEqual(TYPES[car.type].accel * DT + 1e-6);
  });

  it('the officer walks to the driver\'s window and reads the papers, with the same progress as on foot', () => {
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, road, 40, () => c.driver.checkT > 0);
    const off = unit(units, t.officerId), car = unit(units, c.id);
    const w = windowSpot(car);
    expect(Math.hypot(off.x - w.x, off.y - w.y)).toBeLessThan(8);
    expect(off.x).toBeGreaterThan(car.x); // the driver's side of a southbound car
    expect(c.driver.stage).toBe('checking');
    const seen: number[] = [];
    run(units, t, road, 10, () => c.phase !== 'papers', () => seen.push(c.driver.seen));
    expect(seen.every((s, i) => i === 0 || s >= seen[i - 1])).toBe(true);
    expect(c.driver.seen).toBe(1);
    expect(c.phase).toBe('search');
  });

  it('the guard walks once round the car with the mirror; the loop is the progress, 0 to 1', () => {
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, road, 60, () => c.phase === 'search');
    const car = unit(units, c.id), guard = unit(units, t.guardId);
    const k: number[] = [];
    const angles: number[] = [];
    run(units, t, road, 40, () => c.phase !== 'search', () => {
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
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    const ev = run(units, t, road, 120, () => t.gone.has(c.id));
    expect(ev.filter(e => e.carId === c.id).map(e => e.kind)).toEqual(['papersChecked', 'searched', 'passed']);
    expect(units.find(u => u.id === c.id || u.id === c.driverId)).toBeUndefined();
    expect(t.passed).toBe(1);
    expect(carById(t, c.id)!.driver.outcome).toBe('admitted');
    expect(carStatus(carById(t, c.id)!).text).toMatch(/Halvik/);
  });

  it('the boom is down by default, lifts by itself for the cleared car, and drops again behind it', () => {
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, road, 60, () => c.phase === 'release', () => {
      if (c.phase !== 'release') expect(road.barrier.open).toBe(false); // down while the car is being checked
    });
    run(units, t, road, 5, () => road.barrier.open);
    expect(road.barrier.open).toBe(true);
    let past = false;
    run(units, t, road, 30, () => !road.barrier.open, () => { past ||= unit(units, c.id).y > (BARRIER_Y + 1) * TS; });
    expect(road.barrier.open).toBe(false);
    expect(unit(units, c.id).y - unit(units, c.id).r).toBeGreaterThan((BARRIER_Y + 1) * TS); // only once it was clear
    run(units, t, road, 60, () => t.gone.has(c.id));
    expect(t.gone.has(c.id)).toBe(true);
  });

  it('the boom also lifts for the player\'s own vehicles driving for the gate', () => {
    const { units, t, road } = setup();
    const jeep = makeUnit(nextId(units), 'jeep', CAR_LANE_X + 40, (BARRIER_Y + 7) * TS, 'player');
    const r = makeUnit(nextId(units), 'ranger', jeep.x, jeep.y, 'player');
    units.push(jeep, r); r.vehicle = jeep.id; jeep.crew = [r.id];
    orderMove([jeep], CAR_LANE_X + 40, (BARRIER_Y - 8) * TS);
    run(units, t, road, 20, () => jeep.y < (BARRIER_Y - 6) * TS);
    expect(jeep.y).toBeLessThan((BARRIER_Y - 6) * TS); // drove through
    run(units, t, road, 5);
    expect(road.barrier.open).toBe(false);             // and the boom went down again
  });

  it('the sliding gate is on the town side of the barrier', () => {
    expect(SLIDE_Y).toBeGreaterThan(BARRIER_Y + 1);
  });

  it('with the sliding gate closed, cars are still checked but a cleared car waits in the zone until it opens', () => {
    const { units, t, road } = setup();
    const a = spawnCar(t, units)!;
    run(units, t, road, 3);
    const b = spawnCar(t, units)!;
    expect(toggleRoadGate(road.gate, units)).toBe('closing');
    run(units, t, road, 120, () => a.phase === 'release');
    expect(a.phase).toBe('release');                      // papers and search went on as normal
    run(units, t, road, 10);
    const ca = unit(units, a.id);
    expect(a.held).toBe(true);
    expect(carStatus(a).text).toMatch(/waiting for the gate/);
    expect(road.barrier.open).toBe(false);                // the boom stays down
    expect(ca.y).toBeLessThan(BARRIER_Y * TS);           // still north of the barrier
    expect(b.phase).toBe('approach');                     // the next car queues behind it
    toggleRoadGate(road.gate, units);
    run(units, t, road, 200, () => t.gone.has(b.id));
    expect(t.gone.has(a.id)).toBe(true);
    expect(t.gone.has(b.id)).toBe(true);
  });

  it('a closed gate can\'t be driven round: no vehicle path from between the wall and the gate into town', () => {
    const { units, t, road } = setup(false);
    const from = { x: CAR_LANE_X, y: (SLIDE_Y - 1) * TS };      // past the barrier, short of the gate
    for (const r of [TYPES.carA.r, TYPES.jeep.r])
      expect(findPath(from.x, from.y, r, CAR_LANE_X, (H - 1) * TS, 'vehicle')).toBeNull();
    for (const r of [TYPES.carA.r, TYPES.jeep.r])                // nor from town up to the wall
      expect(findPath(CAR_LANE_X, (H - 1) * TS, r, from.x, from.y, 'vehicle')).toBeNull();
    toggleRoadGate(road.gate, units);
    run(units, t, road, 3);
    expect(findPath(from.x, from.y, TYPES.carA.r, CAR_LANE_X, (H - 1) * TS, 'vehicle')).not.toBeNull();
  });

  it('the gate won\'t close on a car driving through it', () => {
    const { units, t, road } = setup();
    const c = spawnCar(t, units)!;
    run(units, t, road, 30, () => { const u = unit(units, c.id); return u.y > SLIDE_Y * TS + 10 && u.y < (SLIDE_Y + 1) * TS; });
    expect(toggleRoadGate(road.gate, units)).toBe('blocked');
    expect(road.gate.open).toBe(true);
  });

  it('cars queue behind each other and are dealt with one at a time', () => {
    const { units, t, road } = setup();
    const a = spawnCar(t, units)!;
    run(units, t, road, 3);
    const b = spawnCar(t, units)!;
    run(units, t, road, 25, () => a.phase === 'search');
    expect(b.phase).toBe('approach');
    const cb = unit(units, b.id), s1 = carSlot(1);
    run(units, t, road, 8);
    expect(Math.hypot(cb.x - s1.x, cb.y - s1.y)).toBeLessThan(12);
    run(units, t, road, 200, () => t.gone.has(b.id));
    expect(t.passed).toBe(2);
    expect(cb.y).toBeGreaterThan((H - 3) * TS);
  });

  it('a new car never reuses the id of one that has left (sprites and the info panel go by id)', () => {
    const { units, t, road } = setup();
    const a = spawnCar(t, units)!;
    run(units, t, road, 120, () => t.gone.has(a.id));
    const b = spawnCar(t, units)!;
    expect(b.id).toBeGreaterThan(a.driverId);
    expect(b.driverId).toBeGreaterThan(b.id);
  });

  it('cars also turn up by themselves, far less often than people on foot', () => {
    const units: Unit[] = [];
    const t = createTraffic(units, {}, lcg(3));
    road = { barrier: createBarrier(false, false), gate: createRoadGate(true) };
    expect(DEFAULT_TRAFFIC.spawnEvery![0]).toBeGreaterThan(DEFAULT_OPTIONS.spawnEvery[1]); // rarer than walkers
    const seen = new Set<number>();
    run(units, t, road, 400, undefined, () => t.cars.forEach(c => seen.add(c.id)));
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(seen.size).toBeLessThanOrEqual(Math.ceil(400 / DEFAULT_TRAFFIC.spawnEvery![0]) + 1);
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
    act.run({ economy: createEconomy(), checkpoint: createCheckpoint(units), traffic: t, units, climbers: createClimbers() });
    expect(t.cars).toHaveLength(1);
    expect(loopLength(searchLoop(unit(units, t.cars[0].id)))).toBeGreaterThan(200);
  });
});

describe('car entry fee', () => {
  it('each car that clears the checkpoint earns $4, shown where it happened', () => {
    const eco = createEconomy();
    const tx = carAdmitted(eco, { x: 10, y: 20 })!;
    expect(PRICES.carAdmission).toBe(4);
    expect(tx.amount).toBe(4);
    expect(tx.at).toEqual({ x: 10, y: 20 });
    expect(eco.funds).toBe(4);
  });
});

describe('smuggler cars', () => {
  const drive = (smugglerChance: number, findChance: number) => {
    const units: Unit[] = [];
    const t = createTraffic(units, { checkTime: [2, 2], spawnEvery: null, smugglerChance, findChance }, lcg(7));
    const r: Road = { barrier: createBarrier(false, false), gate: createRoadGate(true) };
    road = r;
    spawnCar(t, units);
    const events = run(units, t, r, 120, () => t.passed > 0);
    return { t, events, kinds: events.map(e => e.kind) };
  };

  it('a found smuggler is seized for a reward and does not get through as one', () => {
    const { t, kinds } = drive(1, 1);
    expect(kinds).toContain('seized');
    expect(kinds).not.toContain('smuggled');
    expect(t.gone.size + t.cars.length).toBe(1);
    expect(t.cars[0]?.contraband ?? false).toBe(false);
  });

  it('a missed smuggler gets through and is a penalty', () => {
    const { kinds } = drive(1, 0);
    expect(kinds).not.toContain('seized');
    expect(kinds).toContain('smuggled');
  });

  it('an honest car raises neither', () => {
    const { kinds } = drive(0, 1);
    expect(kinds).toContain('passed');
    expect(kinds).not.toContain('seized');
    expect(kinds).not.toContain('smuggled');
  });

  it('seizing pays and a smuggler getting through costs', () => {
    const eco = createEconomy();
    expect(contrabandSeized(eco, null)!.amount).toBe(PRICES.seizure);
    expect(smugglerThrough(eco, null)!.amount).toBe(-PRICES.smuggled);
    expect(eco.funds).toBe(PRICES.seizure - PRICES.smuggled);
  });
});
