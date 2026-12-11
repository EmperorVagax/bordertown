/**
 * Migrants arriving by car at the road checkpoint. A car drives south down the west lane with the
 * same driving as the jeep (engine catching, slow pull-away, gentle braking), stops in the stopping
 * zone in front of the barrier, and is dealt with in two steps:
 * The officer and the customs guard sit in their hut on the east verge while the road is quiet, and
 * come out to their posts when a car is about halfway down the approach.
 *   1. papers: the road officer walks to the driver's window and reads the driver's passport (same
 *      papers and progress as a traveller on foot);
 *   2. search: the customs guard walks once around the car with an under-vehicle mirror; the loop
 *      itself is the progress.
 * Then, if the barrier is up, the car drives on into town and off the map. Only the player raises or
 * lowers the barrier: while it is down, cleared cars wait in the stopping zone and the rest queue.
 * Cars queue behind each other. For now cars only come from the debug menu, and none are refused:
 * see `decideCar` for the hook.
 * Pure logic, no Phaser.
 */
import { TS, H, CAR_LANE_X, CAR_STOP_Y, ROAD_POST_X, BARRIER_Y, HUT_X, HUT_Y } from '../config';
import { cellCenter } from '../world/map';
import { findPath, type Pt } from './pathfinding';
import { makeUnit, nextId, CAR_TYPES, TRAVELLER_TYPES, type Unit } from './units';
import { walkTo, standing, face, type Traveller } from './checkpoint';
import { generateIdentity, DEFAULT_PAPERS, GAME_DATE, type GameDate, type PapersOptions } from './papers';
import { inspect, type Verdict } from './inspection';
import type { Barrier } from './barrier';

export type CarPhase = 'approach' | 'papers' | 'search' | 'release' | 'leaving';

export interface Car {
  id: number;            // the car's unit id
  driverId: number;      // the driver sits inside (hidden), so the car can drive
  phase: CarPhase;
  driver: Traveller;     // the driver's papers and how far they've been read (shared with the info panel)
  search: number;        // 0..1 how far round the car the customs guard has got
  slot: number;          // place in the car queue (0 = in the stopping zone)
  loop: Pt[];            // the guard's walk around this car (world px), set when the search starts
  walked: number;        // px of the loop walked so far
  replan: number;        // s until the car may re-plan toward its slot
}

export interface TrafficOptions {
  maxCars: number;               // queue length on the road
  checkTime: [number, number];   // s to read the driver's papers
  papers: PapersOptions;         // drivers' papers (valid for now: cars can't be refused yet)
  today: GameDate;
}
export const DEFAULT_TRAFFIC: TrafficOptions = {
  maxCars: 3, checkTime: [3, 6], papers: { ...DEFAULT_PAPERS, expiredChance: 0 }, today: GAME_DATE,
};

/** Where a road staffer is relative to their hut: sitting in it, on the way out or in, or out on the verge. */
export type HutState = 'in' | 'exiting' | 'out' | 'entering';
export interface StaffNav { target: Pt | null; retry: number; hut: HutState }

export interface Traffic {
  cars: Car[];                    // on the map, front of the queue first
  gone: Map<number, Car>;         // recently departed, for the info panel
  officerId: number;
  guardId: number;
  officerNav: StaffNav;
  guardNav: StaffNav;
  passed: number;                 // cars let through
  lastId: number;                 // ids handed out so far: a departed car's id is never reused
  opts: TrafficOptions;
  rnd: () => number;
}

export const CAR_SPAWN: Pt = { x: CAR_LANE_X, y: cellCenter(0) };
export const CAR_EXIT: Pt = { x: CAR_LANE_X, y: cellCenter(H - 1) };
export const OFFICER_POST: Pt = { x: cellCenter(ROAD_POST_X), y: cellCenter(BARRIER_Y - 2) };
export const GUARD_POST: Pt = { x: cellCenter(ROAD_POST_X), y: cellCenter(BARRIER_Y - 3) };
/** The hut: two chairs inside, and the doorway in its west wall (just inside, and just outside on the verge). */
export const OFFICER_SEAT: Pt = { x: HUT_X * TS + 36, y: HUT_Y * TS + 16 };
export const GUARD_SEAT: Pt = { x: HUT_X * TS + 36, y: HUT_Y * TS + 48 };
export const HUT_DOOR_IN: Pt = { x: HUT_X * TS + 14, y: HUT_Y * TS + 32 };
export const HUT_DOOR_OUT: Pt = { x: HUT_X * TS - 14, y: HUT_Y * TS + 32 };
/** The staff come out once an incoming car is this far down the road (about halfway to the stopping zone). */
export const ALERT_Y = CAR_STOP_Y / 2;
const CAR_GAP = 64;  // px between queued cars
/** Where the car in queue place `i` stops (0 = the stopping zone). */
export const carSlot = (i: number): Pt => ({ x: CAR_LANE_X, y: CAR_STOP_Y - i * CAR_GAP });
/** The painted stopping zone (world px). */
export const STOP_ZONE = { x0: CAR_LANE_X - 26, x1: CAR_LANE_X + 26, y0: CAR_STOP_Y - 30, y1: CAR_STOP_Y + 26 };

const GONE_KEPT = 10;
const between = (r: () => number, [a, b]: [number, number]) => a + r() * (b - a);

export function createTraffic(units: Unit[], opts: Partial<TrafficOptions> = {}, rnd: () => number = Math.random): Traffic {
  const officer = makeUnit(nextId(units), 'officer', OFFICER_SEAT.x, OFFICER_SEAT.y, 'officer');
  officer.heading = Math.PI; units.push(officer);
  const guard = makeUnit(nextId(units), 'customs', GUARD_SEAT.x, GUARD_SEAT.y, 'officer');
  guard.heading = Math.PI; units.push(guard);
  return { cars: [], gone: new Map(), officerId: officer.id, guardId: guard.id, officerNav: { target: null, retry: 0, hut: 'in' },
    guardNav: { target: null, retry: 0, hut: 'in' }, passed: 0, lastId: guard.id, opts: { ...DEFAULT_TRAFFIC, ...opts }, rnd };
}

/** A car drives in from the north (debug menu). Null when the road queue is full or the spawn is busy. */
export function spawnCar(t: Traffic, units: Unit[]): Car | null {
  if (t.cars.length >= t.opts.maxCars) return null;
  if (!units.every(u => Math.hypot(u.x - CAR_SPAWN.x, u.y - CAR_SPAWN.y) > u.r + 14 + 12)) return null; // walkers on the footpath beside it are fine
  const type = CAR_TYPES[Math.floor(t.rnd() * CAR_TYPES.length) % CAR_TYPES.length];
  const newId = () => (t.lastId = Math.max(t.lastId, nextId(units) - 1) + 1);
  const car = makeUnit(newId(), type, CAR_SPAWN.x, CAR_SPAWN.y, 'motorist');
  car.heading = Math.PI / 2; units.push(car);
  const dtype = TRAVELLER_TYPES[Math.floor(t.rnd() * TRAVELLER_TYPES.length) % TRAVELLER_TYPES.length];
  const driver = makeUnit(newId(), dtype, car.x, car.y, 'motorist');
  driver.vehicle = car.id; car.crew = [driver.id]; units.push(driver);
  const rec: Car = {
    id: car.id, driverId: driver.id, phase: 'approach', search: 0, slot: t.cars.length, loop: [], walked: 0, replan: 0,
    driver: { id: car.id, stage: 'queue', checkTime: between(t.rnd, t.opts.checkTime), checkT: 0, target: null, retry: 0, tries: 0,
      identity: generateIdentity(t.rnd, t.opts.today, t.opts.papers), seen: 0, outcome: null, reasons: [], behavior: 'normal' },
  };
  t.cars.push(rec);
  return rec;
}

/** Send a car (with its driver) to `p`; the engine starts by itself. */
function driveTo(car: Unit, p: Pt) {
  car.path = findPath(car.x, car.y, car.r, p.x, p.y, 'vehicle') ?? [];
  car.stuck = 0; car.bestD = Infinity; car.noProg = 0; car.unload = false;
  if (car.path.length && car.engine === 'off') { car.engine = 'starting'; car.engineT = 0; }
}

const setPath = (u: Unit, pts: Pt[]) => { u.path = pts.map(p => ({ ...p })); u.stuck = 0; u.bestD = Infinity; u.noProg = 0; };

/**
 * Send a staffer to `p` out on the road, leaving the hut through the door first if they are inside.
 * True once they are outside and on their way (or there).
 */
export function staffTo(u: Unit, nav: StaffNav, p: Pt, dt: number): boolean {
  if (nav.hut === 'in' || nav.hut === 'entering') { setPath(u, [HUT_DOOR_IN, HUT_DOOR_OUT]); nav.hut = 'exiting'; nav.target = null; return false; }
  if (nav.hut === 'exiting') { if (u.path.length) return false; nav.hut = 'out'; }
  walkTo(u, nav, p, dt);
  return true;
}

/** Back into the hut through the door, and sit down on their chair facing the road. */
export function staffHome(u: Unit, nav: StaffNav, seat: Pt, dt: number) {
  switch (nav.hut) {
    case 'out':
      walkTo(u, nav, HUT_DOOR_OUT, dt);
      if (standing(u, HUT_DOOR_OUT)) { setPath(u, [HUT_DOOR_IN, seat]); nav.hut = 'entering'; nav.target = null; }
      break;
    case 'exiting': setPath(u, [HUT_DOOR_IN, seat]); nav.hut = 'entering'; break;
    case 'entering': if (!u.path.length) nav.hut = 'in'; break;
    case 'in':
      if (!u.path.length && Math.hypot(u.x - seat.x, u.y - seat.y) > 3) setPath(u, [seat]); // shoved off the chair
      else face(u, Math.PI, dt);
  }
}

const parked = (car: Unit, p: Pt) => !car.path.length && car.speedNow < 1 && Math.hypot(car.x - p.x, car.y - p.y) < 10;

/** Car-frame offset (forward, left) to world: left is the driver's side. */
const carPt = (car: Unit, fwd: number, left: number): Pt => {
  const c = Math.cos(car.heading), s = Math.sin(car.heading);
  return { x: car.x + c * fwd + s * left, y: car.y + s * fwd - c * left };
};
/** Where the officer stands to talk through the driver's window. */
export const windowSpot = (car: Unit): Pt => carPt(car, 4, 28);

/** The customs guard's walk once round the car, starting and ending at the driver's side. */
export function searchLoop(car: Unit): Pt[] {
  const F = 36, L = 30, C = 10; // forward/side clearance, corner cut
  return [[-2, L], [F - C, L], [F, L - C], [F, -L + C], [F - C, -L], [-F + C, -L], [-F, -L + C], [-F, L - C], [-F + C, L], [-4, L]]
    .map(([f, l]) => carPt(car, f, l));
}
export const loopLength = (pts: Pt[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

/**
 * The verdict on a car once its driver's papers have been read. Hook for refusing cars later: today
 * every car is let through (drivers carry valid papers), and the reasons are only recorded.
 */
export function decideCar(c: Car, today: GameDate): Verdict {
  const v = inspect(c.driver.identity, today);
  return { admit: true, reasons: v.reasons }; // TODO: when cars can be refused, return v and turn the car around
}

export interface TrafficEvent { carId: number; kind: 'papersChecked' | 'searched' | 'passed' }

export function updateTraffic(t: Traffic, units: Unit[], barrier: Barrier, dt: number): TrafficEvent[] {
  const byId = new Map(units.map(u => [u.id, u]));
  const events: TrafficEvent[] = [];
  const officer = byId.get(t.officerId), guard = byId.get(t.guardId);
  let officerBusy = false, guardBusy = false;

  // queue places: everyone not yet released moves up
  const waiting = t.cars.filter(c => c.phase !== 'leaving'); // a cleared car waiting for the barrier still holds the zone
  waiting.forEach((c, i) => { c.slot = i; });

  for (const c of t.cars) {
    const car = byId.get(c.id);
    if (!car) continue;
    c.replan -= dt;
    switch (c.phase) {
      case 'approach': {
        const p = carSlot(c.slot);
        if (parked(car, p)) {
          if (c.slot === 0) { c.phase = 'papers'; c.driver.stage = 'called'; }
        } else if (!car.path.length && car.speedNow < 1 && c.replan <= 0) { driveTo(car, p); c.replan = 1; }
        else if (car.path.length && Math.hypot(car.path[car.path.length - 1].x - p.x, car.path[car.path.length - 1].y - p.y) > 2) { driveTo(car, p); }
        break;
      }
      case 'papers': {
        if (!officer) break;
        officerBusy = true;
        const w = windowSpot(car);
        if (staffTo(officer, t.officerNav, w, dt) && standing(officer, w)) {
          face(officer, Math.atan2(car.y - officer.y, car.x - officer.x), dt);
          c.driver.stage = 'checking';
          c.driver.checkT += dt;
          c.driver.seen = Math.min(1, c.driver.checkT / c.driver.checkTime);
          if (c.driver.checkT >= c.driver.checkTime) {
            const v = decideCar(c, t.opts.today);
            c.driver.seen = 1; c.driver.reasons = v.reasons;
            c.phase = 'search'; c.loop = searchLoop(car); c.walked = 0;
            events.push({ carId: c.id, kind: 'papersChecked' });
          }
        }
        break;
      }
      case 'search': {
        if (!guard) { c.search = 1; }
        else {
          guardBusy = true;
          const start = c.loop[0];
          if (c.walked === 0 && !standing(guard, start) && !(guard.path.length && t.guardNav.target === start)) {
            staffTo(guard, t.guardNav, start, dt);       // get to the driver's side first
          } else if (c.walked === 0 && t.guardNav.hut === 'out' && standing(guard, start)) {
            guard.path = c.loop.slice(1).map(p => ({ ...p })); // then once round, along the loop
            guard.stuck = 0; guard.bestD = Infinity; guard.noProg = 0;
            t.guardNav.target = c.loop[c.loop.length - 1];
            c.walked = 0.001;
          } else if (c.walked > 0) {
            // progress: how far along the loop the guard is (nearest point on the loop ahead of the last)
            const total = loopLength(c.loop), done = total - remaining(guard, c.loop);
            c.walked = Math.max(c.walked, done);
            c.search = Math.min(1, c.walked / total);
            if (!guard.path.length) c.search = 1;
          }
        }
        if (c.search >= 1) {
          c.search = 1;
          c.phase = 'release';
          events.push({ carId: c.id, kind: 'searched' });
        }
        break;
      }
      case 'release': {
        // cleared, but only the player opens the barrier: wait in the stopping zone while it is down
        if (barrier.blocking) break;
        c.phase = 'leaving'; c.driver.stage = 'leaving';
        driveTo(car, CAR_EXIT);
        if (c.driver.outcome !== 'admitted') {
          c.driver.outcome = 'admitted'; t.passed++;
          events.push({ carId: c.id, kind: 'passed' });
        }
        break;
      }
      case 'leaving': {
        // the barrier came down before the car got through: back to waiting for it
        if (barrier.blocking && car.y + car.r < BARRIER_Y * TS) { c.phase = 'release'; car.path = []; break; }
        if (!car.path.length && car.speedNow < 1 && c.replan <= 0) { driveTo(car, CAR_EXIT); c.replan = 1; }
        break;
      }
    }
  }

  // gone: cars that reached the south edge leave the map, with their driver
  for (const c of [...t.cars]) {
    const car = byId.get(c.id);
    if (c.phase === 'leaving' && car && Math.hypot(car.x - CAR_EXIT.x, car.y - CAR_EXIT.y) < 24) {
      for (const id of [c.id, c.driverId]) { const i = units.findIndex(u => u.id === id); if (i >= 0) units.splice(i, 1); }
      t.cars.splice(t.cars.indexOf(c), 1);
      c.driver.stage = 'gone'; t.gone.set(c.id, c);
      if (t.gone.size > GONE_KEPT) t.gone.delete(t.gone.keys().next().value!);
    }
  }

  // staff with nothing to do go back to their posts and face the road
  // staff with nothing to do: out at their posts facing the road while a car is coming (once it is about
  // halfway down) or waiting in the zone, otherwise back inside the hut on their chairs
  const alert = t.cars.some(c => c.phase !== 'leaving' && (c.phase !== 'approach' || (byId.get(c.id)?.y ?? 0) >= ALERT_Y));
  const idle = (u: Unit | undefined, nav: StaffNav, post: Pt, seat: Pt) => {
    if (!u) return;
    if (!alert) return staffHome(u, nav, seat, dt);
    if (staffTo(u, nav, post, dt) && standing(u, post)) face(u, Math.PI, dt);
  };
  if (!officerBusy) idle(officer, t.officerNav, OFFICER_POST, OFFICER_SEAT);
  if (!guardBusy) idle(guard, t.guardNav, GUARD_POST, GUARD_SEAT);
  return events;
}

/** Path length the guard still has to walk: to the next waypoint, then along the rest. */
function remaining(guard: Unit, loop: Pt[]): number {
  if (!guard.path.length) return 0;
  let d = Math.hypot(guard.path[0].x - guard.x, guard.path[0].y - guard.y);
  for (let i = 1; i < guard.path.length; i++) d += Math.hypot(guard.path[i].x - guard.path[i - 1].x, guard.path[i].y - guard.path[i - 1].y);
  return Math.min(d, loopLength(loop));
}

/** A car on the map or recently gone, by its unit id. */
export const carById = (t: Traffic, id: number): Car | undefined => t.cars.find(c => c.id === id) ?? t.gone.get(id);

/** One line on where a car is in the checkpoint, for the info panel. */
export function carStatus(c: Car): { text: string; tone: '' | 'good' | 'bad' } {
  switch (c.phase) {
    case 'approach': return { text: c.slot === 0 ? 'Driving up to the stopping zone' : `Queuing on the road, ${c.slot + 1}${['st', 'nd', 'rd'][c.slot] ?? 'th'} in line`, tone: '' };
    case 'papers': return { text: c.driver.checkT > 0 ? `Driver's papers being checked: ${Math.round(c.driver.seen * 100)}%` : 'Officer walking to the driver\'s window', tone: '' };
    case 'search': return { text: `Car being searched: ${Math.round(c.search * 100)}%`, tone: '' };
    case 'release': return { text: 'Cleared: waiting for the barrier to open', tone: 'good' };
    case 'leaving': return c.driver.stage === 'gone' ? { text: 'Drove into Halvik', tone: 'good' } : { text: 'Cleared: driving into Halvik', tone: 'good' };
  }
}
