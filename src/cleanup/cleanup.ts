/**
 * Cleanup crew: a service the Warden calls in to clear a spot of bodies and blood.
 *
 *   1. call       the player picks a spot (`callCleanup`); a box van with two people in black drives in
 *                 from the west edge of town, with the same driving as every vehicle (engine catching,
 *                 slow pull-away, braking for corners), and stops a little short of the spot.
 *   2. work       the crew gets out and opens the back doors. Bodies (the dead, lying on the ground)
 *                 are dragged one at a time, each worker taking the nearest, to the nearest loading
 *                 point on the van (either side door or the back). Once every body is in, they sweep
 *                 the blood away, patch by patch; each patch fades as it is swept.
 *      search     they start with what lies within CLEANUP.sight of the chosen spot, and every body
 *                 they pick up and every patch they sweep lets them see CLEANUP.sight further from
 *                 there, so the search spreads along a trail of bodies and blood until nothing is left
 *                 in sight. They never go more than CLEANUP.range from the van.
 *      nothing   if there is no body and no blood when they get out, they look around (the idle
 *                 look-around animation) and get back in.
 *   3. leave      both climb back in, the doors shut and the van drives back off the west edge,
 *                 taking the bodies with it.
 *
 * Driving: the van keeps to the paved road (road cells are cheaper in its pathfinding) and leaves it
 * only for the last stretch. To reach the other side of the border wall it takes the road gate, the
 * only gap a vehicle fits through (the staff gate and the footpath gap are one cell wide, for people):
 * it drives up to the gate in its own lane (right-hand traffic: north in the east lane, back south in
 * the west lane behind any cars waiting there; it stops for cars and people in its way), and
 * if the barrier is down it raises it, waits for it to go up, drives through and lowers it again
 * behind itself (the game's automatic boom comes down by itself). If the player has shut the sliding
 * gate on the town side of the barrier, the staff open it for their van and shut it again behind it.
 *
 * It is a service: `callCleanup` says whether the crew can come, and `updateCleanup` reports what
 * happened as events, so prices or other reactions (an economy charge per call, per body) hook in
 * from outside without this file knowing about money.
 * Pure logic, no Phaser. Call `updateCleanup` before `updateUnits` each frame.
 */
import { TS, WALL_Y0, WALL_Y1, GATE_X0, GATE_X1, SLIDE_Y } from '../config';
import { toggleBarrier, type Barrier } from '../sim/barrier';
import { toggleRoadGate, type RoadGate } from '../sim/roadGate';
import { cellCenter } from '../world/map';
import { VAN } from './van';
import { canStand, findPath, freeCellsNear, type Pt } from '../sim/pathfinding';
import { makeUnit, nextId, onMap, isVehicle, type Unit } from '../sim/units';
import { walkTo, standing, face } from '../sim/checkpoint';
import { removeBlood, touchBlood, type Blood } from '../combat/blood';
import type { Blob } from '../combat/effects';
import { playIdle, idleRun, type Idle } from '../idle/idle';

export const CLEANUP = {
  sight: 4 * TS,       // px a crew member sees: around the chosen spot, then around each body or patch they clear
  range: 14 * TS,      // px from the van they will go at most, however far the trail leads
  parkDist: 4 * TS + 16, // px short of the spot where the van stops: at the edge of what they see, clear of the mess
  crew: 2,             // people in black who get out
  liftTime: 0.8,       // s to get a grip on a body
  loadTime: 0.7,       // s to heave it into the back
  dragMul: 0.62,       // walking speed while dragging a body
  patchR: 16,          // px of ground swept clean in one go
  sweepTime: 1.9,      // s to sweep one patch
  giveUp: 12,          // s trying to reach a body or a patch before leaving it be
  lookTime: 5,         // s looking around (only when no idle system is given to play the animation)
  doorTime: 0.6,       // s for the rear doors to swing open or shut
  maxJobs: 2,          // crews out at once
  routeTries: 10,      // parking spots tried when the spot itself can't be driven to
};

/** Where the van comes in from and leaves by: the town road at the west edge of the map. */
export const VAN_SPAWN: Pt = { x: cellCenter(0), y: cellCenter(24) };

/** Where the van waits for the road gate, either side of the wall: in the east lane, three rows out. */
// in its own lane (right-hand traffic): north in the east lane, back south in the west lane, behind any cars waiting there
export const GATE_SOUTH: Pt = { x: GATE_X1 * TS, y: cellCenter(SLIDE_Y + 2) }; // south of the sliding gate too
export const GATE_NORTH: Pt = { x: (GATE_X0 + 1) * TS, y: cellCenter(WALL_Y0 - 5) };
/** North of the border wall (the other country's side). */
export const northOfWall = (p: Pt) => p.y < WALL_Y0 * TS;

/** One stretch of a drive. `gate`: goes through the road gate (raise the barrier first); `park`: stop short of `to`. */
export interface Leg { to: Pt; gate?: boolean; park?: boolean }

/** The stretches of a drive from `from` to `to`: straight there, or up to the road gate and then through it. */
export function routeLegs(from: Pt, to: Pt, park = false): Leg[] {
  if (northOfWall(from) === northOfWall(to)) return [{ to, park }];
  return [{ to: northOfWall(from) ? GATE_NORTH : GATE_SOUTH }, { to, park, gate: true }];
}

export type CrewPhase = 'driving' | 'unloading' | 'working' | 'looking' | 'boarding' | 'leaving';
export type WorkerTask = 'free' | 'toBody' | 'lift' | 'carry' | 'load' | 'toPatch' | 'sweep';

/** A bit of blood one worker sweeps in one go. */
export interface Patch { at: Pt; stand: Pt; blobs: Blob[]; alpha0: number[]; t: number }

/** Where on the van a body goes in: the back doors or a side door. */
export type Dock = 'rear' | 'left' | 'right';

export interface Worker {
  id: number;
  task: WorkerTask;
  dock: Dock | null;       // where the body being dragged goes in
  body: number | null;     // the body being fetched or dragged
  patch: Patch | null;     // the blood being swept
  goal: Pt | null;         // where the worker is walking to for this task
  t: number;               // s spent on the current task
  nav: { target: Pt | null; retry: number };
}

export interface CrewJob {
  id: number;
  vanId: number;
  spot: Pt;                // where the player sent them
  phase: CrewPhase;
  workers: Worker[];
  loaded: number[];        // bodies in the van
  seen: Pt[];              // where they can see from: the spot, then every body and patch they cleared
  skipBodies: Set<number>; // bodies they could not get to
  skipBlobs: Set<Blob>;    // blood they could not get to
  doors: number;           // 0 shut .. 1 wide open
  swept: number;           // patches swept
  replan: number;          // s until the van may plan its drive again
  legs: Leg[];             // the rest of the current drive
  reclose: { north: boolean } | null; // the van raised the barrier: lower it again once it is through to this side
  reshut: { north: boolean } | null;  // the van opened the sliding gate: shut it again once it is through
  t: number;               // s in the current phase
}

/** `claimed`, `claimedBlobs`: what some worker of any crew is on, so two crews never take the same. */
export interface Cleanup { jobs: CrewJob[]; lastId: number; served: number; claimed: Set<number>; claimedBlobs: Set<Blob>; opts: typeof CLEANUP }

export const createCleanup = (opts: Partial<typeof CLEANUP> = {}): Cleanup =>
  ({ jobs: [], lastId: 0, served: 0, claimed: new Set(), claimedBlobs: new Set(), opts: { ...CLEANUP, ...opts } });

export type CleanupEventKind = 'arrived' | 'loaded' | 'swept' | 'done' | 'departed';
/** `done`: the crew is back in the van; `bodies` and `patches` say what they cleared on this call. */
export interface CleanupEvent { jobId: number; kind: CleanupEventKind; bodies?: number; patches?: number }

export interface CleanupContext {
  idle?: Idle;              // plays the look-around when there is nothing to clean
  barrier?: Barrier;        // the road gate's barrier: raised for the van (and, if it is a manual one, lowered again behind it)
  roadGate?: RoadGate;      // the sliding gate on the town side of the barrier: staff open it for their van and shut it behind
  rnd?: () => number;
}

/** A body the crew takes away: someone dead, lying on the ground (not in a vehicle, not being moved). */
export const isBody = (u: Unit) => !isVehicle(u) && u.hp <= 0 && onMap(u) && !u.scripted;

/** Van-frame offset (forward, right) to world. */
const vanPt = (van: Unit, fwd: number, right: number): Pt => {
  const c = Math.cos(van.heading), s = Math.sin(van.heading);
  return { x: van.x + c * fwd - s * right, y: van.y + s * fwd + c * right };
};

/** Where a worker stands to load a body through each door (van frame: forward, right), best spot first. */
const DOCK_OFFSETS: Record<Dock, [number, number][]> = {
  rear: [[-(VAN.length / 2 + 10), 0], [-(VAN.length / 2 + 10), 8], [-(VAN.length / 2 + 10), -8], [-(VAN.length / 2 + 18), 0]],
  left: [[-6, -(VAN.width / 2 + 10)], [-12, -(VAN.width / 2 + 10)], [0, -(VAN.width / 2 + 10)], [-6, -(VAN.width / 2 + 18)]],
  right: [[-6, VAN.width / 2 + 10], [-12, VAN.width / 2 + 10], [0, VAN.width / 2 + 10], [-6, VAN.width / 2 + 18]],
};
export const DOCKS: readonly Dock[] = ['rear', 'left', 'right'];

/** Where to stand to load through `dock`, or null when there is no room there (a wall, a building). */
export function dockSpot(van: Unit, dock: Dock): Pt | null {
  for (const [f, r] of DOCK_OFFSETS[dock]) {
    const p = vanPt(van, f, r);
    if (canStand(p.x, p.y, 9)) return p;
  }
  return null;
}

/** The point behind the van's rear doors. */
export const rearSpot = (van: Unit): Pt => dockSpot(van, 'rear') ?? vanPt(van, -(VAN.length / 2 + 10), 0);

/** The loading point nearest to `from` (a body): either side door or the back; `busy` doors are skipped if any other is free. */
export function nearestDock(van: Unit, from: Pt, busy: Dock[] = []): { dock: Dock; at: Pt } {
  let best: { dock: Dock; at: Pt } | null = null, bd = Infinity;
  const free = DOCKS.filter(d => !busy.includes(d) && dockSpot(van, d));
  for (const dock of free.length ? free : DOCKS) {
    const at = dockSpot(van, dock);
    if (!at) continue;
    const d = Math.hypot(at.x - from.x, at.y - from.y);
    if (d < bd) { bd = d; best = { dock, at }; }
  }
  return best ?? { dock: 'rear', at: rearSpot(van) };
}

/** Why the crew can't be called now, or null when it can. */
export function cleanupBlocked(c: Cleanup, units: Unit[]): string | null {
  if (c.jobs.length >= c.opts.maxJobs) return `All ${c.opts.maxJobs} cleanup crews are already out on jobs.`;
  if (!units.every(u => !onMap(u) || Math.hypot(u.x - VAN_SPAWN.x, u.y - VAN_SPAWN.y) > u.r + 15 + 6))
    return 'The road into town is blocked at the west edge. Try again in a moment.';
  return null;
}

/**
 * Cut a drive short so the van stops about `dist` px before `spot`: the path ends where it first comes
 * that close. A path that never comes that close is kept whole.
 */
export function stopShort(path: Pt[], from: Pt, spot: Pt, dist: number, r = 15): Pt[] {
  if (Math.hypot(from.x - spot.x, from.y - spot.y) <= dist) return [];
  let prev = from;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    if (Math.hypot(p.x - spot.x, p.y - spot.y) <= dist) {
      let lo = 0, hi = 1; // where the segment prev -> p crosses the circle
      for (let k = 0; k < 20; k++) {
        const m = (lo + hi) / 2, q = { x: prev.x + (p.x - prev.x) * m, y: prev.y + (p.y - prev.y) * m };
        if (Math.hypot(q.x - spot.x, q.y - spot.y) <= dist) hi = m; else lo = m;
      }
      const q = { x: prev.x + (p.x - prev.x) * hi, y: prev.y + (p.y - prev.y) * hi };
      const end = canStand(q.x, q.y, r, 'vehicle') ? q : p;
      return [...path.slice(0, i), end];
    }
    prev = p;
  }
  return path;
}

/** The van's drive from `from` to near `spot`: to the spot itself, or the nearest place a vehicle can reach. */
export function planDrive(from: Pt, spot: Pt, opts = CLEANUP, r = 15): Pt[] | null {
  const goals: Pt[] = [];
  if (canStand(spot.x, spot.y, r, 'vehicle')) goals.push(spot);
  for (const [cx, cy] of freeCellsNear(spot.x, spot.y, opts.routeTries, 'vehicle')) goals.push({ x: cellCenter(cx), y: cellCenter(cy) });
  for (const g of goals.slice(0, opts.routeTries)) {
    const path = findPath(from.x, from.y, r, g.x, g.y, 'vehicle', true);
    if (path && path.length) return stopShort(path, from, spot, opts.parkDist, r);
  }
  return null;
}

function driveAlong(van: Unit, path: Pt[]) {
  van.path = path; van.stuck = 0; van.bestD = Infinity; van.noProg = 0; van.unload = false;
  if (path.length && van.engine === 'off') { van.engine = 'starting'; van.engineT = 0; }
}

function startLeg(van: Unit, leg: Leg, o: typeof CLEANUP) {
  driveAlong(van, (leg.park ? planDrive(van, leg.to, o, van.r) : findPath(van.x, van.y, van.r, leg.to.x, leg.to.y, 'vehicle', true)) ?? []);
}

/**
 * Drive the van on along its legs, raising the road barrier for the gate and lowering it again behind.
 * True once the last leg is driven (or can't be: it stops where it is).
 */
function steer(job: CrewJob, van: Unit, units: Unit[], o: typeof CLEANUP, barrier?: Barrier, gate?: RoadGate): boolean {
  if (job.reclose && barrier) {
    const through = job.reclose.north ? van.y < WALL_Y0 * TS - 30 : van.y > (WALL_Y1 + 1) * TS + 30;
    if (!barrier.open) job.reclose = null;                   // someone lowered it already
    else if (through && toggleBarrier(barrier, units) !== 'blocked') job.reclose = null;
  }
  if (job.reshut && gate) {
    const through = job.reshut.north ? van.y < SLIDE_Y * TS - 30 : van.y > (SLIDE_Y + 1) * TS + 30;
    if (!gate.open) job.reshut = null;                       // someone shut it already
    else if (through && toggleRoadGate(gate, units) !== 'blocked') job.reshut = null;
  }
  if (van.path.length || van.speedNow >= 1) return false;
  const leg = job.legs[0];
  if (!leg) return true;
  if (leg.gate && (barrier?.blocking || gate?.blocking)) {   // something is shut: open it, then wait
    // an automatic boom (the game's) comes down by itself behind the van; a manual one the van lowers again
    if (barrier && !barrier.open) { toggleBarrier(barrier, units); if (barrier.paths) job.reclose = { north: northOfWall(leg.to) }; }
    if (gate && !gate.open) { toggleRoadGate(gate, units); job.reshut = { north: northOfWall(leg.to) }; }
    return false;
  }
  job.legs.shift();
  startLeg(van, leg, o);
  return false;
}

export type CallResult = { ok: true; job: CrewJob } | { ok: false; reason: string };

/** Send the crew to `spot`. The van and its crew are added to `units`. */
export function callCleanup(c: Cleanup, units: Unit[], spot: Pt): CallResult {
  const why = cleanupBlocked(c, units);
  if (why) return { ok: false, reason: why };
  const legs = routeLegs(VAN_SPAWN, spot, true);
  const last = legs.length > 1 ? (northOfWall(spot) ? GATE_NORTH : GATE_SOUTH) : VAN_SPAWN; // the gate's far side, if it goes through
  if (!planDrive(last, spot, c.opts)) return { ok: false, reason: 'The cleanup van can\'t drive anywhere near there.' };
  const newId = () => Math.max(nextId(units), c.lastId + 1);
  const van = makeUnit(newId(), 'cleanupVan', VAN_SPAWN.x, VAN_SPAWN.y, 'service');
  van.heading = 0; units.push(van); c.lastId = van.id;
  const job: CrewJob = { id: van.id, vanId: van.id, spot: { ...spot }, phase: 'driving', workers: [], loaded: [], seen: [{ ...spot }],
    skipBodies: new Set(), skipBlobs: new Set(), doors: 0, swept: 0, replan: 1, t: 0, legs, reclose: null, reshut: null };
  for (let i = 0; i < c.opts.crew; i++) {
    const w = makeUnit(newId(), 'cleaner', van.x, van.y, 'service');
    w.vehicle = van.id; van.crew.push(w.id); units.push(w); c.lastId = w.id;
    job.workers.push({ id: w.id, task: 'free', dock: null, body: null, patch: null, goal: null, t: 0, nav: { target: null, retry: 0 } });
  }
  startLeg(van, job.legs.shift()!, c.opts);
  if (!van.path.length) driveAlong(van, [{ x: van.x + 1, y: van.y }]);
  c.jobs.push(job);
  return { ok: true, job };
}

/**
 * The crew can see `p`: within `sight` of the spot or of something they already cleared, and within
 * `range` of the van (`van` left out: of the spot).
 */
export function inSight(job: CrewJob, p: Pt, o: typeof CLEANUP, van?: Pt): boolean {
  const base = van ?? job.spot;
  if (Math.hypot(p.x - base.x, p.y - base.y) > o.range) return false;
  return job.seen.some(s => Math.hypot(p.x - s.x, p.y - s.y) <= o.sight);
}
/** Remember a place they cleared: they can see on from there. Close repeats are skipped. */
function sawFrom(job: CrewJob, p: Pt) {
  if (job.seen.every(s => Math.hypot(p.x - s.x, p.y - s.y) > 12)) job.seen.push({ x: p.x, y: p.y });
}
const isCrew = (c: Cleanup, id: number) => c.jobs.some(j => j.workers.some(w => w.id === id));

/** Bodies the crew can see that nobody (of any crew) is on yet. */
function freeBodies(c: Cleanup, job: CrewJob, units: Unit[], van?: Unit) {
  return units.filter(u => isBody(u) && !c.claimed.has(u.id) && !job.skipBodies.has(u.id) && !isCrew(c, u.id) && inSight(job, u, c.opts, van));
}
/** Under the van's body (nobody can sweep there while it is parked on it). */
export function underVan(van: Unit, p: Pt, pad = 3): boolean {
  const c = Math.cos(van.heading), s = Math.sin(van.heading), dx = p.x - van.x, dy = p.y - van.y;
  return Math.abs(dx * c + dy * s) <= VAN.length / 2 + pad && Math.abs(-dx * s + dy * c) <= VAN.width / 2 + pad;
}

/** Blood the crew can see that nobody is sweeping yet (and not under a van). */
function freeBlobs(c: Cleanup, job: CrewJob, blood: Blood, vans: Unit[], van?: Unit) {
  return blood.blobs.filter(b => b.alpha > 0 && !c.claimedBlobs.has(b) && !job.skipBlobs.has(b) && !vans.some(v => underVan(v, b)) && inSight(job, b, c.opts, van));
}

/** Anything left to clear in sight: a body or some blood. */
export const hasWork = (c: Cleanup, job: CrewJob, units: Unit[], blood: Blood, van?: Unit) =>
  freeBodies(c, job, units, van).length > 0 || freeBlobs(c, job, blood, vansOf(c, units), van).length > 0;

/** The cleanup vans on the map. */
const vansOf = (c: Cleanup, units: Unit[]) => units.filter(u => c.jobs.some(j => j.vanId === u.id) && onMap(u));

function nearest<T extends Pt>(list: T[], to: Pt): T | undefined {
  let best: T | undefined, bd = Infinity;
  for (const p of list) { const d = Math.hypot(p.x - to.x, p.y - to.y); if (d < bd) { bd = d; best = p; } }
  return best;
}

/** Stand beside `p` (not on it), on the side facing `from`, and not where the van is. */
function beside(p: Pt, from: Pt, gap: number, van?: Unit): Pt {
  const dx = from.x - p.x, dy = from.y - p.y, d = Math.hypot(dx, dy);
  const ux = d > 0.5 ? dx / d : -1, uy = d > 0.5 ? dy / d : 0;
  for (const a of [0, 0.6, -0.6, 1.2, -1.2, Math.PI]) {
    const c = Math.cos(a), s = Math.sin(a), vx = ux * c - uy * s, vy = ux * s + uy * c;
    const q = { x: p.x + vx * gap, y: p.y + vy * gap };
    if (canStand(q.x, q.y, 9) && !(van && underVan(van, q, 10))) return q;
  }
  return { x: p.x, y: p.y };
}

/** The next patch of blood for a worker: the nearest free blob, with the free blood around it. */
function makePatch(c: Cleanup, job: CrewJob, blood: Blood, from: Pt, van: Unit, vans: Unit[]): Patch | null {
  const free = freeBlobs(c, job, blood, vans, van);
  const first = nearest(free, from);
  if (!first) return null;
  const blobs = free.filter(b => Math.hypot(b.x - first.x, b.y - first.y) <= c.opts.patchR);
  const at = { x: blobs.reduce((s, b) => s + b.x, 0) / blobs.length, y: blobs.reduce((s, b) => s + b.y, 0) / blobs.length };
  return { at, stand: beside(at, from, 9, van), blobs, alpha0: blobs.map(b => b.alpha), t: 0 };
}

function release(c: Cleanup, w: Worker, units: Unit[]) {
  if (w.body !== null) {
    c.claimed.delete(w.body);
    const b = units.find(u => u.id === w.body);
    if (b && b.vehicle === null) b.scripted = false; // dropped where it was
  }
  if (w.patch) for (const b of w.patch.blobs) c.claimedBlobs.delete(b);
  w.task = 'free'; w.dock = null; w.body = null; w.patch = null; w.goal = null; w.t = 0; w.nav.target = null;
}

/** A dragged body trails behind the worker, head first, as if pulled by the shoulders. */
function drag(body: Unit, w: Unit) {
  const c = Math.cos(w.heading), s = Math.sin(w.heading), back = w.r + 9;
  body.x = w.x - c * back; body.y = w.y - s * back;
  body.heading = w.heading - 0.5; // the lying sprite is drawn turned by +0.5 rad: head toward the worker
  body.path = []; body.speedNow = 0;
}

/** One worker's turn at the job. Returns events (a body loaded, a patch swept). */
function work(job: CrewJob, w: Worker, u: Unit, van: Unit, byId: Map<number, Unit>, units: Unit[], blood: Blood, dt: number, c: Cleanup): CleanupEventKind | null {
  const o = c.opts;
  w.t += dt;
  if (w.task === 'free') {
    const body = nearest(freeBodies(c, job, units, van), u);
    if (body) {
      c.claimed.add(body.id);
      w.task = 'toBody'; w.body = body.id; w.goal = beside(body, u, body.r + u.r + 1, van); w.t = 0;
      return null;
    }
    // sweep only once every body is in the van
    if (job.workers.some(x => x.task === 'toBody' || x.task === 'lift' || x.task === 'carry' || x.task === 'load')) {
      w.goal ??= beside(rearSpot(van), u, 16);       // wait by the doors
      walkTo(u, w.nav, w.goal, dt);
      return null;
    }
    const p = makePatch(c, job, blood, u, van, vansOf(c, units));
    w.goal = null;
    if (p) {
      for (const b of p.blobs) c.claimedBlobs.add(b);
      w.task = 'toPatch'; w.patch = p; w.goal = p.stand; w.t = 0;
    }
    return null;
  }
  if (w.task === 'toBody' || w.task === 'lift' || w.task === 'carry' || w.task === 'load') {
    const body = w.body === null ? undefined : byId.get(w.body);
    const still = body && body.hp <= 0 && body.vehicle === null && (w.task !== 'toBody' || isBody(body));
    if (!body || !still) { release(c, w, units); return null; }
    if (w.task === 'toBody') {
      walkTo(u, w.nav, w.goal!, dt);
      if (standing(u, w.goal!)) { w.task = 'lift'; w.t = 0; }
      else if (w.t > o.giveUp) { job.skipBodies.add(body.id); release(c, w, units); }
      return null;
    }
    if (w.task === 'lift') {
      face(u, Math.atan2(body.y - u.y, body.x - u.x), dt);
      if (w.t >= o.liftTime) {
        sawFrom(job, body);                            // from here they may spot the next one
        const d = nearestDock(van, body, job.workers.filter(x => x !== w && x.dock).map(x => x.dock!)); // one worker per door
        body.scripted = true; w.task = 'carry'; w.t = 0; w.dock = d.dock; w.goal = d.at;
      }
      return null;
    }
    if (w.task === 'carry') {
      u.speedMul = o.dragMul;
      w.goal = dockSpot(van, w.dock ?? 'rear') ?? rearSpot(van);
      walkTo(u, w.nav, w.goal, dt);
      drag(body, u);
      if (standing(u, w.goal) || (Math.hypot(u.x - w.goal.x, u.y - w.goal.y) < 8 && w.t > 1)) { w.task = 'load'; w.t = 0; u.path = []; }
      return null;
    }
    // load: turn to the door, heave it in
    u.speedMul = 1;
    face(u, w.dock === 'rear' || !w.dock ? van.heading : Math.atan2(van.y - u.y, van.x - u.x), dt);
    drag(body, u);
    if (w.t >= o.loadTime) {
      body.scripted = false; body.vehicle = van.id; body.x = van.x; body.y = van.y; // in the back (not a seat: it rides along)
      job.loaded.push(body.id); c.claimed.delete(body.id);
      w.task = 'free'; w.dock = null; w.body = null; w.goal = null; w.t = 0;
      return 'loaded';
    }
    return null;
  }
  // toPatch / sweep
  const p = w.patch!;
  if (w.task === 'toPatch') {
    walkTo(u, w.nav, p.stand, dt);
    if (standing(u, p.stand)) { w.task = 'sweep'; w.t = 0; }
    else if (w.t > o.giveUp) { for (const b of p.blobs) job.skipBlobs.add(b); release(c, w, units); }
    return null;
  }
  face(u, Math.atan2(p.at.y - u.y, p.at.x - u.x), dt);
  p.t += dt;
  const k = Math.min(1, p.t / o.sweepTime);
  p.blobs.forEach((b, i) => { b.alpha = p.alpha0[i] * (1 - k); });
  touchBlood(blood);
  if (k < 1) return null;
  removeBlood(blood, p.blobs);
  for (const b of p.blobs) c.claimedBlobs.delete(b);
  sawFrom(job, p.at);                                 // from here they may spot more
  job.swept++;
  w.task = 'free'; w.patch = null; w.goal = null; w.t = 0;
  return 'swept';
}

/** Workers who can still do something (alive, on their feet). */
const able = (u: Unit | undefined): u is Unit => !!u && u.hp > 0 && !u.down;

/** Advance every crew by dt. Removes vans that drove off the map, with their crew and the bodies inside. */
export function updateCleanup(c: Cleanup, units: Unit[], blood: Blood, dt: number, ctx: CleanupContext = {}): CleanupEvent[] {
  const byId = new Map(units.map(u => [u.id, u]));
  const events: CleanupEvent[] = [];
  const o = c.opts;
  for (const job of [...c.jobs]) {
    const van = byId.get(job.vanId);
    if (!van) { c.jobs.splice(c.jobs.indexOf(job), 1); continue; }
    job.t += dt; job.replan -= dt;
    const ev = (kind: CleanupEventKind, more: Partial<CleanupEvent> = {}) => events.push({ jobId: job.id, kind, ...more });
    const setPhase = (p: CrewPhase) => { job.phase = p; job.t = 0; };
    const openDoors = job.phase === 'working';
    job.doors = Math.max(0, Math.min(1, job.doors + (openDoors ? dt : -dt) / o.doorTime));

    switch (job.phase) {
      case 'driving': {
        if (steer(job, van, units, o, ctx.barrier, ctx.roadGate)) {    // there (or as near as it gets): crew out
          van.unload = true; setPhase('unloading'); ev('arrived');
        }
        break;
      }
      case 'unloading': {
        if (van.crew.length) break;                     // unloads once the van has rolled to a stop
        if (hasWork(c, job, units, blood, van)) { setPhase('working'); break; }
        setPhase('looking');                            // nothing here: a look round, then back in
        for (const w of job.workers) { const u = byId.get(w.id); if (u && ctx.idle) playIdle(ctx.idle, u, 'lookAround', ctx.rnd); }
        break;
      }
      case 'looking': {
        const looking = ctx.idle ? job.workers.some(w => idleRun(ctx.idle!, w.id)) : job.t < o.lookTime;
        if (!looking && job.t > 0.2) setPhase('boarding');
        break;
      }
      case 'working': {
        for (const w of job.workers) {
          const u = byId.get(w.id);
          if (!able(u) || u.vehicle !== null) { if (w.task !== 'free') release(c, w, units); continue; }
          const k = work(job, w, u, van, byId, units, blood, dt, c);
          if (k) ev(k);
        }
        const busy = job.workers.some(w => w.task !== 'free' && able(byId.get(w.id)));
        if (!busy && !hasWork(c, job, units, blood, van)) setPhase('boarding');
        break;
      }
      case 'boarding': {
        const crew = job.workers.map(w => byId.get(w.id)).filter(able);
        for (const u of crew) {
          if (u.vehicle !== null || u.boarding !== null) continue;
          u.speedMul = 1;
          u.boarding = van.id; u.boardTries = 0;          // walk to the van and climb in (units.ts does the rest)
          u.path = findPath(u.x, u.y, u.r, van.x, van.y) ?? [];
          u.stuck = 0; u.bestD = Infinity; u.noProg = 0;
        }
        if (crew.every(u => u.vehicle === van.id) || job.t > 30) {
          ev('done', { bodies: job.loaded.length, patches: job.swept });
          c.served++;
          setPhase('leaving');
          if (!van.crew.length) break;                   // nobody left to drive: it stays (removed below)
          job.legs = routeLegs(van, VAN_SPAWN); job.replan = 1;
        }
        break;
      }
      case 'leaving': {
        if (van.crew.length && steer(job, van, units, o, ctx.barrier, ctx.roadGate) && job.replan <= 0) {
          job.legs = routeLegs(van, VAN_SPAWN); job.replan = 1; // stopped short (blocked): plan the way out again
        }
        if (Math.hypot(van.x - VAN_SPAWN.x, van.y - VAN_SPAWN.y) < 24 || !van.crew.length) {
          const gone = new Set([van.id, ...van.crew, ...job.loaded]);
          for (let i = units.length - 1; i >= 0; i--) if (gone.has(units[i].id)) units.splice(i, 1);
          c.jobs.splice(c.jobs.indexOf(job), 1);
          ev('departed', { bodies: job.loaded.length });
        }
        break;
      }
    }
  }
  return events;
}

/** The job a unit (van or crew member) belongs to. */
export const jobOf = (c: Cleanup, id: number): CrewJob | undefined =>
  c.jobs.find(j => j.vanId === id || j.workers.some(w => w.id === id));

/** Visual body turn for a crew member who is sweeping (the shoulders swing with the broom); 0 otherwise. */
export function sweepSwing(c: Cleanup, id: number): number {
  const w = jobOf(c, id)?.workers.find(x => x.id === id);
  return w?.task === 'sweep' && w.patch ? Math.sin(w.patch.t * 7) * 0.3 : 0;
}
