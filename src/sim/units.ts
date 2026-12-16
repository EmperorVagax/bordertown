import type { Stamina } from './stamina';
import { cellOf, cellCenter, isBlockedCell } from '../world/map';
import { canStand, findPath, freeCellsNear, type Pt, type Layer } from './pathfinding';
import { TYPES, type UnitType } from './templates';
import { CITIZEN_SPAWNS, newWander, updateWander, type Wander } from './citizens';
import { woundMul } from '../combat/tactics';
import type { Faction } from '../combat/factions';

export { TYPES, TRAVELLER_TYPES, CAR_TYPES, type UnitType } from './templates';

/** What a unit is doing in the world: the player's own, townsfolk, people at the border checkpoint, or a called-in service (cleanup crew). */
export type Role = 'player' | 'citizen' | 'traveller' | 'inspector' | 'enemy' | 'motorist' | 'officer' | 'service';

export interface Unit {
  id: number; type: UnitType; role: Role; r: number; speed: number; hp: number; maxHp: number;
  x: number; y: number; heading: number; path: Pt[]; selected: boolean; stuck: number;
  speedNow: number;   // current forward speed (px/s), ramps with accel
  gaitPhase: number;  // advances pi per footstep
  stepSide: 1 | -1;   // which foot is down (alternates)
  stepped: boolean;   // true for the update in which a foot landed
  bestD: number; noProg: number; // progress watchdog for the current waypoint
  // --- crew (people) ---
  vehicle: number | null;  // id of the vehicle this person rides in (hidden from the map while inside)
  boarding: number | null; // id of the vehicle this person is walking to, to get in
  boardTries: number;
  // --- vehicles ---
  crew: number[];          // ids of the people inside; crew[0] drives
  engine: 'off' | 'starting' | 'running';
  engineT: number;         // seconds spent cranking the engine
  started: boolean;        // true for the update in which the engine caught
  unload: boolean;         // crew gets out as soon as the vehicle has rolled to a stop
  // --- townsfolk ---
  wander: Wander | null;   // set for citizens: they stroll around town on their own
  down?: boolean;          // knocked down by non-lethal force: alive, but lies still
  speedMul?: number;       // speed factor from what it is doing (sprinting, fleeing); 1 when unset
  stamina?: Stamina;       // sprint stamina, created on the first sprint order
  slowMul?: number;        // speed factor from what was done to it (staggered); 1 when unset
  captive?: 'cuffed' | 'jailed'; // taken prisoner: led away in cuffs, then locked in a cell
  busy?: 'escort';         // on a job of its own (taking a prisoner in): can't be selected or ordered
  scripted?: boolean;      // moved by a script (inside the prison), not by paths; left out of crowd pushing
  pose?: 'sit' | 'lie';    // drawn sitting (a little lower) or lying down, e.g. a prisoner on their bunk
  face?: number;           // heading to turn to once it arrives (set by a facing drag); cleared when reached
  lift?: number;           // px raised above the ground (a climber on the wall); drawn higher, same ground position
  faction?: Faction;       // overrides the type's side (e.g. a traveller who makes a run for it)
  waitingFor?: number | null; // vehicles: id of the car or person ahead it has stopped for
  waitT?: number;          // vehicles: s it has waited for that one
}

/** A fresh unit of `type` standing at world position (x, y). Citizens get a stroll plan of their own. */
export function makeUnit(id: number, type: UnitType, x: number, y: number, role: Role = 'player', rnd: () => number = Math.random): Unit {
  const t = TYPES[type];
  return { id, type, role, r: t.r, speed: t.speed, hp: t.hp, maxHp: t.hp,
    x, y, heading: -Math.PI / 2, path: [], selected: false, stuck: 0,
    speedNow: 0, gaitPhase: 0, stepSide: 1, stepped: false, bestD: Infinity, noProg: 0,
    vehicle: null, boarding: null, boardTries: 0, crew: [], engine: 'off', engineT: 0, started: false, unload: false,
    wander: role === 'citizen' ? newWander(rnd) : null };
}

/** Next free unit id. */
export const nextId = (units: Unit[]) => units.reduce((m, u) => Math.max(m, u.id), 0) + 1;

/** Rangers on duty at the start; more are hired at Ranger HQ (sim/hiring.ts). */
export const STARTING_RANGERS = 1;

/** The game starts without jeeps (they are bought at a garage); tests pass `jeeps` to park some on the town road. */
export function createUnits(rnd: () => number = Math.random, rangers = STARTING_RANGERS, jeeps: [number, number][] = []): Unit[] {
  const units: Unit[] = [];
  let id = 1;
  const spawn = (type: UnitType, cx: number, cy: number, role: Role = 'player') =>
    units.push(makeUnit(id++, type, cellCenter(cx), cellCenter(cy), role, rnd));
  for (let i = 0; i < rangers; i++) spawn('ranger', 25 + i, 24);
  for (const [cx, cy] of jeeps) spawn('jeep', cx, cy);
  for (const [cx, cy] of CITIZEN_SPAWNS) spawn('citizen', cx, cy, 'citizen');
  for (const [cx, cy] of SOLDIER_SPAWNS) units.push({ ...makeUnit(id++, 'soldier', cellCenter(cx), cellCenter(cy), 'enemy', rnd), heading: Math.PI / 2 });
  for (const [cx, cy] of GUARD_SPAWNS) spawn('guard', cx, cy);
  return units;
}

/** Combat test: one Aldermoor soldier standing still across the border (west of the checkpoint), facing the town. */
export const SOLDIER_SPAWNS: [number, number][] = [[24, 12]];
/** Two border guards posted by the checkpoint, on our side of the wall beside the footpath. */
export const GUARD_SPAWNS: [number, number][] = [[27, 21], [28, 21]];

export const isVehicle = (u: Unit) => TYPES[u.type].seats > 0;
/** Which cells stop it: vehicles can't use the footpath gap or a closed road barrier. */
/** How a unit moves through the map: vehicles by road, rangers and guards (staff) also through the staff gate. */
export const layerOf = (u: Unit): Layer => (isVehicle(u) ? 'vehicle' : u.role === 'player' ? 'staff' : 'foot');
/** On the map (not sitting inside a vehicle). */
export const onMap = (u: Unit) => u.vehicle === null;
/** The player can select and order it (rangers and vehicles, not townsfolk). */
export const isControllable = (u: Unit) => TYPES[u.type].controllable;
/** Can take a move order: a controllable person on foot, or a vehicle with a driver. */
export const canMove = (u: Unit) => isControllable(u) && onMap(u) && (!isVehicle(u) || u.crew.length > 0);
export const freeSeats = (v: Unit) => TYPES[v.type].seats - v.crew.length;

/**
 * Send the given units toward (wx, wy); a group is spread over distinct free cells.
 * Empty vehicles and people inside vehicles are skipped. Returns the units that got the order.
 */
export function orderMove(all: Unit[], wx: number, wy: number): Unit[] {
  const list = all.filter(canMove);
  if (!list.length) return list;
  for (const u of list) u.face = undefined;
  const cells = freeCellsNear(wx, wy, list.length, list.some(isVehicle) ? 'vehicle' : 'foot');
  const pool = cells.slice();
  const sorted = list.slice().sort((a, b) => Math.hypot(a.x - wx, a.y - wy) - Math.hypot(b.x - wx, b.y - wy));
  const exact = list.length === 1 && !isBlockedCell(cellOf(wx), cellOf(wy));
  for (const u of sorted) {
    let bi = -1, bd = Infinity;
    pool.forEach((c, i) => {
      const d = Math.hypot(cellCenter(c[0]) - u.x, cellCenter(c[1]) - u.y);
      if (d < bd) { bd = d; bi = i; }
    });
    if (bi < 0) continue;
    const c = pool.splice(bi, 1)[0];
    const tx = exact ? wx : cellCenter(c[0]);
    const ty = exact ? wy : cellCenter(c[1]);
    u.path = findPath(u.x, u.y, u.r, tx, ty, layerOf(u)) ?? [];
    u.stuck = 0; u.bestD = Infinity; u.noProg = 0; u.boarding = null;
    if (isVehicle(u)) { u.unload = false; if (u.path.length && u.engine === 'off') { u.engine = 'starting'; u.engineT = 0; } }
  }
  return list;
}

/** Formation for a facing order: `n` spots in a line across the facing direction, centred on (x, y). */
export const FORMATION = { spacing: 26 }; // px between neighbours
export function formationSpots(n: number, x: number, y: number, angle: number, spacing = FORMATION.spacing): Pt[] {
  const px = -Math.sin(angle), py = Math.cos(angle); // across the facing direction
  return Array.from({ length: n }, (_, i) => { const o = (i - (n - 1) / 2) * spacing; return { x: x + px * o, y: y + py * o }; });
}

/**
 * Move there and face `angle` on arrival (RTS-style drag): people line up across the facing direction,
 * each keeping their side so the paths don't cross. A spot nobody can stand on falls back to the
 * nearest free cell. Vehicles in the selection just get a normal move.
 */
export function orderMoveFacing(all: Unit[], wx: number, wy: number, angle: number): Unit[] {
  const list = all.filter(canMove);
  const people = list.filter(u => !isVehicle(u)), cars = list.filter(isVehicle);
  if (cars.length) orderMove(cars, wx, wy);
  const spots = formationSpots(people.length, wx, wy, angle);
  const px = -Math.sin(angle), py = Math.cos(angle), side = (u: Unit) => (u.x - wx) * px + (u.y - wy) * py;
  const sorted = people.slice().sort((a, b) => side(a) - side(b));
  const used = new Set<string>();
  sorted.forEach((u, i) => {
    let t = spots[i];
    const key = (c: [number, number]) => `${c[0]},${c[1]}`;
    if (!canStand(t.x, t.y, u.r, layerOf(u)) || used.has(key([cellOf(t.x), cellOf(t.y)]))) {
      const c = freeCellsNear(t.x, t.y, people.length + 2, layerOf(u)).find(q => !used.has(key(q)));
      if (c) t = { x: cellCenter(c[0]), y: cellCenter(c[1]) };
    }
    used.add(key([cellOf(t.x), cellOf(t.y)]));
    u.path = findPath(u.x, u.y, u.r, t.x, t.y, layerOf(u)) ?? [];
    u.stuck = 0; u.bestD = Infinity; u.noProg = 0; u.boarding = null;
    u.face = angle;
  });
  return list;
}

const BOARD_REACH = 10; // px gap between a person's edge and the vehicle's edge at which they climb in

/**
 * People in `list` walk to vehicle `v` and get in, nearest first, as long as seats are free.
 * Returns how many were sent to board (0 when the vehicle is full).
 */
export function orderBoard(list: Unit[], v: Unit): number {
  if (!isVehicle(v) || !onMap(v)) return 0;
  const people = list.filter(u => isControllable(u) && onMap(u) && !isVehicle(u))
    .sort((a, b) => Math.hypot(a.x - v.x, a.y - v.y) - Math.hypot(b.x - v.x, b.y - v.y));
  const n = Math.min(people.length, freeSeats(v));
  people.slice(0, n).forEach(p => {
    p.boarding = v.id; p.boardTries = 0;
    p.path = findPath(p.x, p.y, p.r, v.x, v.y, layerOf(p)) ?? [];
    p.stuck = 0; p.bestD = Infinity; p.noProg = 0;
  });
  return n;
}

/** The crew gets out once the vehicle has stopped (it brakes now if it is moving). */
export function orderUnload(list: Unit[]): number {
  let n = 0;
  for (const v of list) if (isVehicle(v) && v.crew.length) { v.path = []; v.unload = true; n++; }
  return n;
}

function board(p: Unit, v: Unit) {
  p.vehicle = v.id; p.boarding = null; p.path = []; p.speedNow = 0; p.x = v.x; p.y = v.y;
  if (p.selected) { p.selected = false; v.selected = true; }
  v.crew.push(p.id);
}

/** Put the crew on standable spots around the stopped vehicle; the engine is switched off. */
function unloadNow(v: Unit, byId: Map<number, Unit>) {
  const crew = v.crew.map(id => byId.get(id)!).filter(Boolean);
  const used: Pt[] = [];
  const spots: Pt[] = [];
  // sides first (doors), then behind, then in front, at growing distance
  for (const dist of [v.r + 11, v.r + 22, v.r + 34]) for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI * 0.75, -Math.PI * 0.75, 0, Math.PI / 4, -Math.PI / 4]) {
    spots.push({ x: v.x + Math.cos(v.heading + a) * dist, y: v.y + Math.sin(v.heading + a) * dist });
  }
  const fallback = freeCellsNear(v.x, v.y, crew.length + 4).map(c => ({ x: cellCenter(c[0]), y: cellCenter(c[1]) }));
  for (const p of crew) {
    const spot = [...spots, ...fallback].find(s => canStand(s.x, s.y, p.r) && used.every(q => Math.hypot(q.x - s.x, q.y - s.y) >= p.r * 2))
      ?? { x: v.x, y: v.y };
    used.push(spot);
    p.x = spot.x; p.y = spot.y; p.vehicle = null; p.heading = v.heading; p.speedNow = 0; p.path = [];
    p.stuck = 0; p.bestD = Infinity; p.noProg = 0;
    if (v.selected) p.selected = true;
  }
  v.selected = false;
  v.crew = []; v.unload = false; v.engine = 'off'; v.engineT = 0;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function nextWaypoint(u: Unit) { u.path.shift(); u.bestD = Infinity; u.noProg = 0; }

/** Corner speed at the joint between segments a->b and b->c: full speed straight on, crawling at hairpins. */
function cornerSpeed(top: number, a: Pt, b: Pt, c: Pt) {
  const t = Math.abs(wrap(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)));
  return top * (0.22 + 0.78 * Math.pow(Math.cos(t / 2), 4));
}

/** Highest speed from which the vehicle can still brake down for every corner ahead and stop at the end. */
export function brakingLimit(u: Unit): number {
  const t = TYPES[u.type];
  let lim = t.speed, dist = 0, prev: Pt = { x: u.x, y: u.y };
  for (let i = 0; i < u.path.length; i++) {
    const p = u.path[i];
    dist += Math.hypot(p.x - prev.x, p.y - prev.y);
    const vEnd = i === u.path.length - 1 ? 0 : cornerSpeed(t.speed, prev, p, u.path[i + 1]);
    lim = Math.min(lim, Math.sqrt(vEnd * vEnd + 2 * t.brake * 0.85 * dist));
    if (dist > (t.speed * t.speed) / (2 * t.brake) + 40) break; // nothing further away can matter
    prev = p;
  }
  return lim;
}

function rollForward(u: Unit, dt: number) {
  const step = u.speedNow * dt;
  const vx = Math.cos(u.heading) * step, vy = Math.sin(u.heading) * step;
  const ox = u.x, oy = u.y;
  if (canStand(u.x + vx, u.y + vy, u.r, 'vehicle')) { u.x += vx; u.y += vy; }
  else if (canStand(u.x + vx, u.y, u.r, 'vehicle')) u.x += vx;
  else if (canStand(u.x, u.y + vy, u.r, 'vehicle')) u.y += vy;
  const moved = Math.hypot(u.x - ox, u.y - oy);
  if (moved < step * 0.2) u.speedNow *= 0.5; // scraping a wall bleeds speed
  return { moved, step };
}

/**
 * Driving (vehicles): needs a driver and a running engine, turns only as fast as it is rolling allows,
 * pulls away gently and builds speed, and brakes ahead of corners and the destination.
 */
/**
 * Gap (px) a vehicle keeps to a person ahead of it, and to a vehicle ahead (room for the customs guard to
 * walk round a car being searched); s before it stops minding an empty parked vehicle.
 */
export const YIELD = { gap: 6, carGap: 30, giveUp: 8 };

/** How far a unit reaches out from its centre along a heading (a vehicle is longer than it is wide). */
const reachAlong = (u: Unit) => (isVehicle(u) ? u.r * 1.6 : u.r);

/**
 * What a moving vehicle has to stop for: the nearest car or person (alive, on the map) in the lane
 * ahead of it, within its braking distance and a bit. Returns the speed it may go at most to stop
 * short of that one, and who it is. Two vehicles that each have the other ahead (meeting at a corner):
 * the one with the lower id goes first. An empty vehicle parked in the way that it has waited behind
 * for YIELD.giveUp s it no longer minds (it squeezes past as before); people and crewed vehicles it
 * always waits for (most people dodge anyway, see dodgeVehicles; the player's own under orders don't).
 */
export function yieldLimit(u: Unit, units: Unit[]): { limit: number; who: Unit | null } {
  const t = TYPES[u.type], c = Math.cos(u.heading), s = Math.sin(u.heading);
  const front = reachAlong(u);
  const look = (u.speedNow * u.speedNow) / (2 * t.brake) + 28;
  let limit = Infinity, who: Unit | null = null;
  for (const o of units) {
    if (o === u || !onMap(o) || o.hp <= 0 || o.scripted) continue;
    if (u.waitingFor === o.id && (u.waitT ?? 0) > YIELD.giveUp && isVehicle(o) && !o.crew.length) continue; // parked and empty
    const dx = o.x - u.x, dy = o.y - u.y, fwd = dx * c + dy * s, side = -dx * s + dy * c;
    const back = reachAlong(o);
    if (fwd <= 0 || fwd - back > front + look) continue;
    if (Math.abs(side) > u.r * 0.9 + (isVehicle(o) ? o.r * 1.2 : o.r)) continue;
    if (isVehicle(o) && o.path.length && u.id < o.id) { // meeting: does it have me ahead too? then I go first
      const oc = Math.cos(o.heading), os = Math.sin(o.heading), of = -dx * oc - dy * os, osd = dx * os - dy * oc;
      if (of > 0 && Math.abs(osd) <= o.r * 0.9 + u.r * 1.2) continue;
    }
    const gap = Math.max(0, fwd - front - back - (isVehicle(o) ? YIELD.carGap : YIELD.gap));
    const lim = Math.sqrt(2 * t.brake * 0.8 * gap);
    if (lim < limit) { limit = lim; who = o; }
  }
  return { limit, who };
}

function drive(u: Unit, dt: number, units: Unit[] = []) {
  const t = TYPES[u.type];
  if (!u.crew.length) { u.path = []; u.engine = 'off'; }
  if (u.engine === 'starting') {
    u.engineT += dt;
    if (u.engineT >= t.startTime) { u.engine = 'running'; u.started = true; }
  }
  if (!u.path.length || u.engine !== 'running') {   // no orders (or still cranking): brake to a halt
    u.speedNow = Math.max(0, u.speedNow - t.brake * dt);
    if (u.speedNow > 0) rollForward(u, dt);
    return;
  }
  const wp = u.path[0];
  const isLast = u.path.length === 1;
  const dx = wp.x - u.x, dy = wp.y - u.y, d = Math.hypot(dx, dy);
  if (!isLast && d <= 12) { nextWaypoint(u); return; }
  if (isLast && d <= Math.max(u.speedNow * dt, 0.75)) {
    if (canStand(wp.x, wp.y, u.r, 'vehicle')) { u.x = wp.x; u.y = wp.y; }
    u.speedNow = 0;
    nextWaypoint(u);
    return;
  }
  // steering: a car cannot turn on the spot; it turns faster the more it rolls
  const roll = Math.min(1, u.speedNow / 45);
  const rate = t.turnRate * (0.45 + 0.55 * roll);
  const want = wrap(Math.atan2(dy, dx) - u.heading);
  u.heading = wrap(u.heading + clamp(want, -rate * dt, rate * dt));
  const facing = Math.max(0, Math.cos(wrap(Math.atan2(dy, dx) - u.heading)));
  // crawl (never fully zero) so it can always creep round a tight turn or onto its final spot
  let crawl = facing > 0.3 ? 14 : 6;
  if (isLast) crawl = Math.min(crawl, 2 + d * 1.5); // ease onto the final spot
  let target = Math.max(Math.min(t.speed * facing * facing, brakingLimit(u)), crawl);
  // something in the lane ahead: slow down to stop short of it, and wait
  const y = yieldLimit(u, units);
  if (y.who && y.who.id === u.waitingFor) u.waitT = (u.waitT ?? 0) + (y.limit < 2 ? dt : 0);
  else { u.waitingFor = y.who?.id ?? null; u.waitT = 0; }
  const waiting = y.limit < target;
  if (waiting) target = y.limit < 2 ? 0 : y.limit;
  if (u.speedNow < target) {
    // pulls away gently, then gets into its stride
    const pull = 0.4 + 0.6 * Math.min(1, u.speedNow / 60);
    u.speedNow = Math.min(target, u.speedNow + t.accel * pull * dt);
  } else u.speedNow = Math.max(target, u.speedNow - t.brake * dt);
  const { moved, step } = rollForward(u, dt);
  if (waiting) { u.stuck = 0; u.noProg = 0; return; }   // held up, not stuck: the watchdogs wait too
  if (u.speedNow > 5) u.stuck = moved < step * 0.2 ? u.stuck + dt : 0;
  if (u.stuck > 1.5) { u.path = []; u.stuck = 0; return; }
  if (d < u.bestD - 1) { u.bestD = d; u.noProg = 0; } else u.noProg += dt;
  if (u.noProg > 4) nextWaypoint(u);
}

/**
 * Walking movement (people): turns at a limited rate, only walks forward once roughly
 * facing the target, ramps speed up with acceleration, and pulses speed with each footstep.
 */
function moveWalk(u: Unit, dt: number) {
  const t = TYPES[u.type];
  const wp = u.path[0];
  const isLast = u.path.length === 1;
  const dx = wp.x - u.x, dy = wp.y - u.y, d = Math.hypot(dx, dy);
  if (!isLast && d <= 8) { nextWaypoint(u); return; }          // passing a waypoint: just aim at the next one
  if (isLast && d <= Math.max(u.speedNow * dt, 1)) {           // arriving: settle exactly, never a visible jump
    if (canStand(wp.x, wp.y, u.r, layerOf(u))) { u.x = wp.x; u.y = wp.y; }
    nextWaypoint(u);
    return;
  }
  // turn toward the waypoint, limited rate
  const want = wrap(Math.atan2(dy, dx) - u.heading);
  u.heading = wrap(u.heading + clamp(want, -t.turnRate * dt, t.turnRate * dt));
  // slow down (to ~0 past 90 degrees off) while not facing the way we need to go
  const facing = Math.max(0, Math.cos(wrap(Math.atan2(dy, dx) - u.heading)));
  const target = u.speed * (u.speedMul ?? 1) * (u.slowMul ?? 1) * woundMul(u.hp, u.maxHp) * facing * facing; // the hurt move slower
  u.speedNow = u.speedNow < target
    ? Math.min(target, u.speedNow + t.accel * dt)
    : Math.max(target, u.speedNow - t.accel * 3 * dt);
  // each footstep: speed dips as the foot lands, peaks mid-stride
  const gaitMul = 1 - t.gait + t.gait * Math.abs(Math.sin(u.gaitPhase));
  const step = u.speedNow * gaitMul * dt;
  const vx = Math.cos(u.heading) * step, vy = Math.sin(u.heading) * step;
  const ox = u.x, oy = u.y;
  const layer = layerOf(u);
  if (canStand(u.x + vx, u.y + vy, u.r, layer)) { u.x += vx; u.y += vy; }
  else if (canStand(u.x + vx, u.y, u.r, layer)) u.x += vx;
  else if (canStand(u.x, u.y + vy, u.r, layer)) u.y += vy;
  const moved = Math.hypot(u.x - ox, u.y - oy);
  const before = Math.floor(u.gaitPhase / Math.PI);
  u.gaitPhase += (moved / t.stride) * Math.PI;
  if (Math.floor(u.gaitPhase / Math.PI) > before) { u.stepped = true; u.stepSide = u.stepSide === 1 ? -1 : 1; }
  // watchdogs: jammed against something, or circling a waypoint we cannot reach
  if (u.speedNow > 5) u.stuck = moved < step * 0.2 ? u.stuck + dt : 0;
  if (u.stuck > 1.2) { u.path = []; u.stuck = 0; return; }
  if (d < u.bestD - 1) { u.bestD = d; u.noProg = 0; } else u.noProg += dt;
  if (u.noProg > 3) nextWaypoint(u);
}

/** A person walking to a vehicle: climb in when close, follow it if it drove off, give up if unreachable. */
function updateBoarding(p: Unit, byId: Map<number, Unit>) {
  const v = byId.get(p.boarding!);
  if (!v || !onMap(v) || freeSeats(v) <= 0) { p.boarding = null; return; }
  if (Math.hypot(v.x - p.x, v.y - p.y) <= p.r + v.r + BOARD_REACH && v.speedNow < 5) { board(p, v); return; }
  if (!p.path.length) {
    if (++p.boardTries > 3) { p.boarding = null; return; }
    p.path = findPath(p.x, p.y, p.r, v.x, v.y, layerOf(p)) ?? [];
    p.bestD = Infinity; p.noProg = 0;
  }
}

export function updateUnits(units: Unit[], dt: number): void {
  const byId = new Map(units.map(u => [u.id, u]));
  for (const u of units) {
    u.stepped = false; u.started = false;
    if (!onMap(u)) {                                   // riding: carried along
      const v = byId.get(u.vehicle!);
      if (v) { u.x = v.x; u.y = v.y; u.heading = v.heading; }
      continue;
    }
    if (u.scripted) { u.path = []; continue; }        // moved by its script (the prison walk)
    if (u.hp <= 0 || u.down) { u.path = []; u.speedNow = 0; u.wander = null; continue; } // the dead and the knocked-down stay where they fell
    if (isVehicle(u)) {
      drive(u, dt, units);
      if (u.unload && u.speedNow < 1) unloadNow(u, byId);
      continue;
    }
    if (u.boarding !== null) { updateBoarding(u, byId); if (!onMap(u)) continue; }
    if (!u.path.length && u.wander) updateWander(u, dt);
    if (!u.path.length) {
      u.speedNow = 0;
      if (u.face !== undefined) {                       // arrived from a facing order: turn to face that way
        const want = Math.atan2(Math.sin(u.face - u.heading), Math.cos(u.face - u.heading)), turn = TYPES[u.type].turnRate * dt;
        if (Math.abs(want) <= turn) { u.heading = u.face; u.face = undefined; } else u.heading += Math.sign(want) * turn;
      }
      continue;
    }
    moveWalk(u, dt);
  }
  dodgeVehicles(units, dt);
  const live = units.filter(u => onMap(u) && !u.scripted);
  for (let it = 0; it < 2; it++) {
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, min = a.r + b.r;
      if (d >= min) continue;
      const push = (min - d) / 2, nx = dx / d, ny = dy / d;
      const am = a.path.length > 0 || a.speedNow > 1, bm = b.path.length > 0 || b.speedNow > 1;
      let wa = am === bm ? 1 : am ? 0.3 : 1.7;
      const av = isVehicle(a), bv = isVehicle(b);
      if (av !== bv) wa = av ? 0 : 2;                  // people cannot shove a jeep around: the person gives way
      const wb = 2 - wa;
      const ax = a.x - nx * push * wa, ay = a.y - ny * push * wa;
      const bx = b.x + nx * push * wb, by = b.y + ny * push * wb;
      if (canStand(ax, ay, a.r, layerOf(a))) { a.x = ax; a.y = ay; }
      if (canStand(bx, by, b.r, layerOf(b))) { b.x = bx; b.y = by; }
    }
  }
}

/** How people on foot get out of the way of a moving vehicle (px, s, px/s). */
export const DODGE = { minSpeed: 12, lookAhead: 1.3, margin: 8, speedMul: 1.3 };

/**
 * People on foot step aside from a vehicle that is coming at them: one in its lane, ahead of it, that it
 * would reach within `lookAhead` seconds. They sidestep out of its way (to whichever side they already
 * lean to) and then carry on with what they were doing: their path, stroll or post is left alone.
 * The player's own units under orders keep going; idle ones step aside like everyone else. People
 * getting into a vehicle, the downed, captives and scripted walkers don't.
 */
export function dodgeVehicles(units: Unit[], dt: number): void {
  const movers = units.filter(v => isVehicle(v) && onMap(v) && v.speedNow > DODGE.minSpeed);
  if (!movers.length) return;
  for (const u of units) {
    if (isVehicle(u) || !onMap(u) || u.scripted || u.down || u.hp <= 0 || u.captive || u.boarding !== null) continue;
    if (u.role === 'player' && u.path.length) continue;
    let sx = 0, sy = 0;
    for (const v of movers) {
      const c = Math.cos(v.heading), s = Math.sin(v.heading);
      const dx = u.x - v.x, dy = u.y - v.y;
      const fwd = dx * c + dy * s, side = -dx * s + dy * c; // side > 0: to the vehicle's right
      const reach = v.r + u.r + v.speedNow * DODGE.lookAhead, half = v.r + u.r + DODGE.margin;
      if (fwd < -v.r || fwd > reach || Math.abs(side) >= half) continue;
      let dir = side >= 0 ? 1 : -1;
      if (Math.abs(side) < 2) dir = canStand(u.x - s * 4, u.y + c * 4, u.r, layerOf(u)) ? 1 : -1; // dead ahead: the side with room
      sx += -s * dir; sy += c * dir;
    }
    const n = Math.hypot(sx, sy);
    if (n < 1e-6) continue;
    const step = u.speed * DODGE.speedMul * dt, vx = sx / n * step, vy = sy / n * step, layer = layerOf(u);
    const ox = u.x, oy = u.y;
    if (canStand(u.x + vx, u.y + vy, u.r, layer)) { u.x += vx; u.y += vy; }
    else if (canStand(u.x + vx, u.y, u.r, layer)) u.x += vx;
    else if (canStand(u.x, u.y + vy, u.r, layer)) u.y += vy;
    const moved = Math.hypot(u.x - ox, u.y - oy), t = TYPES[u.type];
    const before = Math.floor(u.gaitPhase / Math.PI);       // feet keep stepping while it sidesteps
    u.gaitPhase += (moved / t.stride) * Math.PI;
    if (Math.floor(u.gaitPhase / Math.PI) > before) { u.stepped = true; u.stepSide = u.stepSide === 1 ? -1 : 1; }
    u.bestD = Infinity; u.stuck = 0;                         // pushed off its line: not stuck, just waiting
  }
}

/**
 * The way changed (a barrier went up or down): vehicles on the move plan again to where they were
 * heading, and stop if they can't get there any more.
 */
export function replanVehicles(units: Unit[]): void {
  for (const v of units) {
    if (!isVehicle(v) || !onMap(v) || !v.path.length) continue;
    const goal = v.path[v.path.length - 1];
    v.path = findPath(v.x, v.y, v.r, goal.x, goal.y, 'vehicle') ?? [];
    v.stuck = 0; v.bestD = Infinity; v.noProg = 0;
  }
}
