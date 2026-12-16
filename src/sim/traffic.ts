/**
 * Migrants arriving by car at the road checkpoint. A car drives south down the west lane with the
 * same driving as the jeep (engine catching, slow pull-away, gentle braking), stops in the stopping
 * zone in front of the barrier, and is dealt with in two steps:
 * The officer and the customs guard sit in their hut on the east verge while the road is quiet, and
 * come out to their posts when a car is about halfway down the approach.
 *   1. papers: the road officer walks to the driver's window and reads the driver's passport (same
 *      papers and progress as a traveller on foot);
 *   2. search: by hand. The player taps spots on the car (boot, seats, wheels...). The customs guard walks
 *      to each one and searches it, which takes time while the queue waits. Contraband hides in one spot.
 * Then the boom barrier lifts by itself, the car drives on into town and off the map, and the boom drops
 * again. The player's control is the sliding gate on the town side of the barrier (src/sim/roadGate.ts):
 * closed, cars are still checked, but a cleared car waits in the zone (boom down) until it opens.
 * Cars queue behind each other. They turn up by themselves, far less often than people on foot (and
 * from the debug menu). Which vehicles come depends on the day (`opts.kinds`, from src/content/traffic.ts):
 * none on the first days, then cars, trucks and buses, then military convoys and VIP cars. None are refused yet:
 * see `decideCar` for the hook.
 * Pure logic, no Phaser.
 */
import { TS, H, CAR_LANE_X, CAR_STOP_Y, ROAD_POST_X, BARRIER_Y, HUT_X, HUT_Y, GATE_X0, GATE_X1, SLIDE_Y } from '../config';
import { cellCenter } from '../world/map';
import { findPath, type Pt } from './pathfinding';
import { makeUnit, nextId, isVehicle, onMap, CAR_TYPES, TRAVELLER_TYPES, type Unit, type UnitType } from './units';
import type { VehicleKind } from '../content/types';
import { walkTo, standing, face, type Traveller } from './checkpoint';
import { generateIdentity, DEFAULT_PAPERS, GAME_DATE, type GameDate, type PapersOptions } from './papers';
import { inspect, type Verdict } from './inspection';
import { toggleBarrier, type Barrier } from './barrier';
import type { RoadGate } from './roadGate';

export type SpotId = 'boot' | 'rear' | 'front' | 'wheels' | 'engine';
/** The places on a car the player can search: where the guard stands (car-frame forward/left px) and s it takes. */
export const SEARCH_SPOTS: { id: SpotId; label: string; fwd: number; left: number; time: number }[] = [
  { id: 'boot', label: 'Boot', fwd: -44, left: 0, time: 4 },
  { id: 'rear', label: 'Back seats', fwd: -12, left: 30, time: 3 },
  { id: 'front', label: 'Front seats', fwd: 12, left: 30, time: 3 },
  { id: 'wheels', label: 'Wheels', fwd: 28, left: -30, time: 2 },
  { id: 'engine', label: 'Engine bay', fwd: 44, left: 0, time: 4 },
];
export const spotInfo = (id: SpotId) => SEARCH_SPOTS.find(s => s.id === id)!;

export type CarPhase = 'approach' | 'papers' | 'search' | 'release' | 'leaving';

export interface Car {
  id: number;            // the car's unit id
  kind: VehicleKind;     // car, truck, bus, military, convoy (one vehicle of it) or vip
  driverId: number;      // the driver sits inside (hidden), so the car can drive
  phase: CarPhase;
  driver: Traveller;     // the driver's papers and how far they've been read (shared with the info panel)
  search: number;        // 0..1 how many of the car's spots have been searched
  slot: number;          // place in the car queue (0 = in the stopping zone)
  done: SpotId[];        // spots searched so far
  current: SpotId | null; // the spot the guard is searching now
  spotT: number;         // s spent on the current spot
  hideAt: SpotId | null; // where the contraband is hidden (null: an honest car); only searching it turns it up
  replan: number;        // s until the car may re-plan toward its slot
  held: boolean;         // cleared, but waiting in the zone for the closed sliding gate
  contraband: boolean;   // carrying contraband (the player can't see this; only a search can turn it up)
  seized: boolean;       // the search found it
}

export interface TrafficOptions {
  maxCars: number;               // queue length on the road
  spawnEvery: [number, number] | null; // s between cars arriving by themselves (null: only from the debug menu)
  checkTime: [number, number];   // s to read the driver's papers
  papers: PapersOptions;         // drivers' papers (valid for now: cars can't be refused yet)
  today: GameDate;
  smugglerChance: number;        // 0..1 chance a car carries hidden contraband
  kinds: VehicleKind[];          // vehicles that arrive by themselves today (empty: the road stays quiet)
}
export const DEFAULT_TRAFFIC: TrafficOptions = {
  // cars come far less often than people on foot (they arrive every 6 to 28 s, see checkpoint.ts)
  maxCars: 3, spawnEvery: [45, 120], checkTime: [3, 6], papers: { ...DEFAULT_PAPERS, expiredChance: 0, sealForged: 0, issuedForged: 0 }, today: GAME_DATE,
  smugglerChance: 0.2, kinds: ['car'],
};

/** The unit types each kind of vehicle is drawn from. A convoy is a few military trucks in a row. */
export const KIND_TYPES: Record<VehicleKind, readonly UnitType[]> = {
  car: CAR_TYPES, truck: ['truck'], bus: ['bus'], military: ['militaryTruck'], convoy: ['militaryTruck'], vip: ['vipCar'],
};
export const CONVOY_SIZE = 3;
const CONVOY_GAP = 2.5; // s between a convoy's vehicles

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
  spawnT: number;                 // s until the next car arrives by itself
  pending: TrafficEvent[];        // events raised by the player's taps, reported on the next tick
  lastId: number;                 // ids handed out so far: a departed car's id is never reused
  convoyLeft: number;             // vehicles of the current convoy still to arrive
  shut?: boolean;                 // closed for the night (see dayCycle.ts): no cars arrive
  opts: TrafficOptions;
  rnd: () => number;
}

export const CAR_SPAWN: Pt = { x: CAR_LANE_X, y: cellCenter(0) };
export const CAR_EXIT: Pt = { x: CAR_LANE_X, y: cellCenter(H - 1) };
export const OFFICER_POST: Pt = { x: cellCenter(ROAD_POST_X), y: cellCenter(BARRIER_Y - 2) };
export const GUARD_POST: Pt = { x: cellCenter(ROAD_POST_X), y: cellCenter(BARRIER_Y - 1) }; // clear of the gate's pocket
/** The hut: two chairs inside, and the doorway in its west wall (just inside, and just outside on the verge). */
export const OFFICER_SEAT: Pt = { x: HUT_X * TS + 36, y: HUT_Y * TS + 16 };
export const GUARD_SEAT: Pt = { x: HUT_X * TS + 36, y: HUT_Y * TS + 48 };
export const HUT_DOOR_IN: Pt = { x: HUT_X * TS + 14, y: HUT_Y * TS + 32 };
export const HUT_DOOR_OUT: Pt = { x: HUT_X * TS - 14, y: HUT_Y * TS + 32 };
/** The staff come out once an incoming car is this far down the road (about halfway to the stopping zone). */
export const ALERT_Y = CAR_STOP_Y / 2;
const CAR_GAP = 64;  // px between queued cars
/** Where the second car in line waits, clear of the guard's walk round the car in the zone. */
export const QUEUE_Y = CAR_STOP_Y - 86;
/** Where the car in queue place `i` stops: 0 = the stopping zone, the rest queue up the road behind it. */
export const carSlot = (i: number): Pt => ({ x: CAR_LANE_X, y: i === 0 ? CAR_STOP_Y : QUEUE_Y - (i - 1) * CAR_GAP });
/** The painted stopping zone (world px). */
export const STOP_ZONE = { x0: CAR_LANE_X - 26, x1: CAR_LANE_X + 26, y0: CAR_STOP_Y - 30, y1: CAR_STOP_Y + 26 };

const GONE_KEPT = 10;
const between = (r: () => number, [a, b]: [number, number]) => a + r() * (b - a);

export function createTraffic(units: Unit[], opts: Partial<TrafficOptions> = {}, rnd: () => number = Math.random): Traffic {
  const officer = makeUnit(nextId(units), 'officer', OFFICER_SEAT.x, OFFICER_SEAT.y, 'officer');
  officer.heading = Math.PI; units.push(officer);
  const guard = makeUnit(nextId(units), 'customs', GUARD_SEAT.x, GUARD_SEAT.y, 'officer');
  guard.heading = Math.PI; units.push(guard);
  const o = { ...DEFAULT_TRAFFIC, ...opts };
  return { cars: [], gone: new Map(), officerId: officer.id, guardId: guard.id, officerNav: { target: null, retry: 0, hut: 'in' },
    guardNav: { target: null, retry: 0, hut: 'in' }, passed: 0, pending: [], lastId: guard.id, convoyLeft: 0, opts: o, rnd,
    spawnT: o.spawnEvery ? o.spawnEvery[0] / 2 + rnd() * o.spawnEvery[0] / 2 : 0 }; // the first car turns up a little sooner
}

const pick = <T>(r: () => number, xs: readonly T[]): T => xs.length === 1 ? xs[0] : xs[Math.floor(r() * xs.length) % xs.length];

/**
 * A vehicle drives in from the north. `kind` picks what it is; left out, it is the next vehicle of a
 * convoy under way, or one of today's kinds (a car if none: the debug menu spawns one any day).
 * Null when the road queue is full or the spawn is busy.
 */
export function spawnCar(t: Traffic, units: Unit[], kind?: VehicleKind): Car | null {
  if (t.cars.length >= t.opts.maxCars) return null;
  if (!units.every(u => Math.hypot(u.x - CAR_SPAWN.x, u.y - CAR_SPAWN.y) > u.r + 14 + 12)) return null; // walkers on the footpath beside it are fine
  const k: VehicleKind = kind ?? (t.convoyLeft > 0 ? 'convoy' : t.opts.kinds.length ? pick(t.rnd, t.opts.kinds) : 'car');
  if (k === 'convoy') t.convoyLeft = t.convoyLeft > 0 ? t.convoyLeft - 1 : CONVOY_SIZE - 1;
  const types = KIND_TYPES[k];
  const type = types === CAR_TYPES ? CAR_TYPES[Math.floor(t.rnd() * CAR_TYPES.length) % CAR_TYPES.length] : pick(t.rnd, types);
  const newId = () => (t.lastId = Math.max(t.lastId, nextId(units) - 1) + 1);
  const car = makeUnit(newId(), type, CAR_SPAWN.x, CAR_SPAWN.y, 'motorist');
  car.heading = Math.PI / 2; units.push(car);
  const dtype = TRAVELLER_TYPES[Math.floor(t.rnd() * TRAVELLER_TYPES.length) % TRAVELLER_TYPES.length];
  const driver = makeUnit(newId(), dtype, car.x, car.y, 'motorist');
  driver.vehicle = car.id; car.crew = [driver.id]; units.push(driver);
  const rec: Car = {
    id: car.id, kind: k, driverId: driver.id, phase: 'approach', search: 0, slot: t.cars.length, done: [], current: null, spotT: 0, replan: 0, held: false,
    contraband: false, hideAt: null, seized: false,
    driver: { id: car.id, stage: 'queue', checkTime: between(t.rnd, t.opts.checkTime), checkT: 0, target: null, retry: 0, tries: 0,
      identity: generateIdentity(t.rnd, t.opts.today, t.opts.papers), seen: 0, outcome: null, reasons: [], behavior: 'normal', impatience: 0, patience: 120 },
  };
  rec.contraband = t.rnd() < t.opts.smugglerChance;
  if (rec.contraband) rec.hideAt = SEARCH_SPOTS[Math.floor(t.rnd() * SEARCH_SPOTS.length) % SEARCH_SPOTS.length].id;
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

/** Where the guard stands to search a spot of this car. */
export const spotPoint = (car: Unit, id: SpotId): Pt => { const sp = spotInfo(id); return carPt(car, sp.fwd, sp.left); };
/** Where the guard waits, at the driver's side, while the player picks the next spot. */
const searchWait = (car: Unit): Pt => carPt(car, -2, 30);

/**
 * The player taps a spot to search it. False when the car isn't waiting to be searched, the guard is
 * already busy with a spot, or that spot is done.
 */
export function searchSpot(t: Traffic, carId: number, id: SpotId): boolean {
  const c = t.cars.find(x => x.id === carId);
  if (!c || c.phase !== 'search' || c.current || c.done.includes(id)) return false;
  c.current = id; c.spotT = 0;
  return true;
}

/** The player is done searching (or gives up): the car is let through as it is. False when no search is under way. */
export function finishSearch(t: Traffic, carId: number): boolean {
  const c = t.cars.find(x => x.id === carId);
  if (!c || c.phase !== 'search') return false;
  c.current = null; c.phase = 'release';
  t.pending.push({ carId: c.id, kind: 'searched' });
  return true;
}

/**
 * The verdict on a car once its driver's papers have been read. Hook for refusing cars later: today
 * every car is let through (drivers carry valid papers), and the reasons are only recorded.
 */
export function decideCar(c: Car, today: GameDate): Verdict {
  const v = inspect(c.driver.identity, today);
  return { admit: true, reasons: v.reasons }; // TODO: when cars can be refused, return v and turn the car around
}

export interface TrafficEvent { carId: number; kind: 'papersChecked' | 'searched' | 'passed' | 'seized' | 'smuggled' }

/**
 * One tick of the road. `gate` is the player's sliding gate: while it is closed, cars that are not yet
 * through it queue behind it. `barrier` is the automatic boom: this lifts it for a cleared car (and for
 * the player's own vehicles) and lowers it again once they are through.
 */
export function updateTraffic(t: Traffic, units: Unit[], barrier: Barrier, gate: RoadGate, dt: number): TrafficEvent[] {
  const byId = new Map(units.map(u => [u.id, u]));
  const events: TrafficEvent[] = t.pending.splice(0);
  // arrivals: now and then a car turns up by itself (try again shortly if the road is full or busy)
  if (!t.shut && t.opts.spawnEvery && (t.opts.kinds.length || t.convoyLeft > 0)) {
    t.spawnT -= dt;
    if (t.spawnT <= 0) t.spawnT = !spawnCar(t, units) ? 3 : t.convoyLeft > 0 ? CONVOY_GAP : between(t.rnd, t.opts.spawnEvery);
  }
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
            c.phase = 'search';
            events.push({ carId: c.id, kind: 'papersChecked' });
          }
        }
        break;
      }
      case 'search': {
        // by hand: the guard goes where the player points and searches there; with nothing to search he waits at the driver's side
        if (!guard) { if (c.current) { c.spotT = spotInfo(c.current).time; } }
        else {
          guardBusy = true;
          const spot = c.current ? spotPoint(car, c.current) : searchWait(car);
          if (staffTo(guard, t.guardNav, spot, dt) && standing(guard, spot)) {
            face(guard, Math.atan2(car.y - guard.y, car.x - guard.x), dt);
            if (c.current) c.spotT += dt;
          }
        }
        if (c.current && c.spotT >= spotInfo(c.current).time) {
          const found = c.contraband && c.hideAt === c.current;
          c.done.push(c.current); c.current = null; c.spotT = 0;
          c.search = c.done.length / SEARCH_SPOTS.length;
          if (found) { c.seized = true; c.contraband = false; c.hideAt = null; events.push({ carId: c.id, kind: 'seized' }); }
          if (found || c.done.length >= SEARCH_SPOTS.length) { c.phase = 'release'; events.push({ carId: c.id, kind: 'searched' }); } // nothing left to look for
        }
        break;
      }
      case 'release': {
        // cleared: once the sliding gate is open the boom lifts by itself, and the car goes once it is fully up
        c.held = gate.blocking;
        if (c.held) break;
        if (barrier.blocking) { if (!barrier.open) toggleBarrier(barrier, units); break; }
        c.phase = 'leaving'; c.driver.stage = 'leaving';
        driveTo(car, CAR_EXIT);
        c.driver.outcome = 'admitted'; t.passed++;
        events.push({ carId: c.id, kind: 'passed' });
        if (c.contraband) events.push({ carId: c.id, kind: 'smuggled' }); // it got through
        break;
      }
      case 'leaving': {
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

  autoBarrier(t, units, barrier, byId);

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

/** The boom's reach for the player's own vehicles: five cells north of it, and south to just past the sliding gate. */
const BOOM_NEAR = { x0: GATE_X0 * TS - 16, x1: (GATE_X1 + 1) * TS + 16, y0: (BARRIER_Y - 5) * TS, y1: (SLIDE_Y + 3) * TS };
const inBox = (u: Unit, b: typeof BOOM_NEAR) => u.x > b.x0 && u.x < b.x1 && u.y > b.y0 && u.y < b.y1;

/**
 * The boom runs itself: down by default, up while a cleared car is going through or one of the player's
 * crewed vehicles (or the cleanup van) is near it, and down again once they are clear (it won't come down on anyone).
 */
function autoBarrier(t: Traffic, units: Unit[], barrier: Barrier, byId: Map<number, Unit>) {
  const clearY = (BARRIER_Y + 1) * TS + 8;
  const want = t.cars.some(c => {
    const car = byId.get(c.id);
    return car && ((c.phase === 'release' && !c.held) || c.phase === 'leaving') && car.y - car.r < clearY;
  }) || units.some(u => isVehicle(u) && onMap(u) && u.role !== 'motorist' && u.crew.length > 0 && inBox(u, BOOM_NEAR)); // anyone of ours at the wheel near it
  if (want !== barrier.open) toggleBarrier(barrier, units); // lowering is refused while a vehicle is under it: tried again next tick
}

/** A car on the map or recently gone, by its unit id. */
export const carById = (t: Traffic, id: number): Car | undefined => t.cars.find(c => c.id === id) ?? t.gone.get(id);

/** One line on where a car is in the checkpoint, for the info panel. */
export function carStatus(c: Car): { text: string; tone: '' | 'good' | 'bad' } {
  switch (c.phase) {
    case 'approach': return { text: c.slot === 0 ? 'Driving up to the stopping zone' : `Queuing on the road, ${c.slot + 1}${['st', 'nd', 'rd'][c.slot] ?? 'th'} in line`, tone: '' };
    case 'papers': return { text: c.driver.checkT > 0 ? `Driver's papers being checked: ${Math.round(c.driver.seen * 100)}%` : 'Officer walking to the driver\'s window', tone: '' };
    case 'search': return { text: c.current ? `Searching the ${spotInfo(c.current).label.toLowerCase()}…` : `Car search: ${c.done.length} of ${SEARCH_SPOTS.length} spots checked`, tone: '' };
    case 'release': return c.held ? { text: 'Cleared: waiting for the gate to open', tone: '' } : { text: 'Cleared: the barrier is going up', tone: 'good' };
    case 'leaving': return c.driver.stage === 'gone' ? { text: 'Drove into Rhosenburg', tone: 'good' } : { text: 'Cleared: driving into Rhosenburg', tone: 'good' };
  }
}
