/**
 * Cleanup crew: a service the Warden calls in to clear a spot of bodies and blood.
 *
 *   1. call       the player picks a spot (`callCleanup`); a box van with two people in black drives in
 *                 from the west edge of town, with the same driving as every vehicle (engine catching,
 *                 slow pull-away, braking for corners), and stops a little short of the spot.
 *   2. work       the crew gets out and opens the back doors. Bodies (the dead, lying on the ground
 *                 within CLEANUP.radius of the spot) are dragged to the back of the van one at a time,
 *                 each worker taking the nearest. Once every body is in, they sweep the blood away,
 *                 patch by patch; each patch fades as it is swept.
 *      nothing   if there is no body and no blood when they get out, they look around (the idle
 *                 look-around animation) and get back in.
 *   3. leave      both climb back in, the doors shut and the van drives back off the west edge,
 *                 taking the bodies with it.
 *
 * It is a service: `callCleanup` says whether the crew can come, and `updateCleanup` reports what
 * happened as events, so prices or other reactions (an economy charge per call, per body) hook in
 * from outside without this file knowing about money.
 * Pure logic, no Phaser. Call `updateCleanup` before `updateUnits` each frame.
 */
import { TS } from '../config';
import { cellCenter } from '../world/map';
import { VAN } from './van';
import { canStand, findPath, freeCellsNear, type Pt } from '../sim/pathfinding';
import { makeUnit, nextId, onMap, isVehicle, type Unit } from '../sim/units';
import { walkTo, standing, face } from '../sim/checkpoint';
import { bloodWithin, removeBlood, touchBlood, type Blood } from '../combat/blood';
import type { Blob } from '../combat/effects';
import { playIdle, idleRun, type Idle } from '../idle/idle';

export const CLEANUP = {
  radius: 4 * TS,      // px around the chosen spot that the crew clears (bodies and blood)
  parkDist: 4 * TS + 16, // px short of the spot where the van stops: at the edge of the area, clear of the mess
  crew: 2,             // people in black who get out
  liftTime: 0.8,       // s to get a grip on a body
  loadTime: 0.7,       // s to heave it into the back
  dragMul: 0.62,       // walking speed while dragging a body
  patchR: 16,          // px of ground swept clean in one go
  sweepTime: 1.9,      // s to sweep one patch
  giveUp: 12,          // s trying to reach a body or a patch before leaving it be
  lookTime: 5,         // s looking around (only when no idle system is given to play the animation)
  doorTime: 0.6,       // s for the rear doors to swing open or shut
  maxJobs: 1,          // crews out at once
  routeTries: 10,      // parking spots tried when the spot itself can't be driven to
};

/** Where the van comes in from and leaves by: the town road at the west edge of the map. */
export const VAN_SPAWN: Pt = { x: cellCenter(0), y: cellCenter(24) };

export type CrewPhase = 'driving' | 'unloading' | 'working' | 'looking' | 'boarding' | 'leaving';
export type WorkerTask = 'free' | 'toBody' | 'lift' | 'carry' | 'load' | 'toPatch' | 'sweep';

/** A bit of blood one worker sweeps in one go. */
export interface Patch { at: Pt; stand: Pt; blobs: Blob[]; alpha0: number[]; t: number }

export interface Worker {
  id: number;
  task: WorkerTask;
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
  loaded: number[];        // bodies in the back of the van
  claimed: Set<number>;    // bodies a worker is on
  skipBodies: Set<number>; // bodies they could not get to
  claimedBlobs: Set<Blob>;
  skipBlobs: Set<Blob>;    // blood they could not get to
  doors: number;           // 0 shut .. 1 wide open
  swept: number;           // patches swept
  replan: number;          // s until the van may plan its drive again
  t: number;               // s in the current phase
}

export interface Cleanup { jobs: CrewJob[]; lastId: number; served: number; opts: typeof CLEANUP }

export const createCleanup = (opts: Partial<typeof CLEANUP> = {}): Cleanup =>
  ({ jobs: [], lastId: 0, served: 0, opts: { ...CLEANUP, ...opts } });

export type CleanupEventKind = 'arrived' | 'loaded' | 'swept' | 'done' | 'departed';
/** `done`: the crew is back in the van; `bodies` and `patches` say what they cleared on this call. */
export interface CleanupEvent { jobId: number; kind: CleanupEventKind; bodies?: number; patches?: number }

export interface CleanupContext {
  idle?: Idle;              // plays the look-around when there is nothing to clean
  rnd?: () => number;
}

/** A body the crew takes away: someone dead, lying on the ground (not in a vehicle, not being moved). */
export const isBody = (u: Unit) => !isVehicle(u) && u.hp <= 0 && onMap(u) && !u.scripted;

/** The point behind the van's rear doors where bodies are loaded. */
export function rearSpot(van: Unit): Pt {
  const c = Math.cos(van.heading), s = Math.sin(van.heading);
  for (const [back, side] of [[VAN.length / 2 + 10, 0], [VAN.length / 2 + 10, 12], [VAN.length / 2 + 10, -12], [VAN.length / 2 + 20, 0]]) {
    const p = { x: van.x - c * back - s * side, y: van.y - s * back + c * side };
    if (canStand(p.x, p.y, 9)) return p;
  }
  return { x: van.x - c * (VAN.length / 2 + 10), y: van.y - s * (VAN.length / 2 + 10) };
}

/** Why the crew can't be called now, or null when it can. */
export function cleanupBlocked(c: Cleanup, units: Unit[]): string | null {
  if (c.jobs.length >= c.opts.maxJobs) return 'The cleanup crew is already out on a job.';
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
    const path = findPath(from.x, from.y, r, g.x, g.y, 'vehicle');
    if (path && path.length) return stopShort(path, from, spot, opts.parkDist, r);
  }
  return null;
}

function driveAlong(van: Unit, path: Pt[]) {
  van.path = path; van.stuck = 0; van.bestD = Infinity; van.noProg = 0; van.unload = false;
  if (path.length && van.engine === 'off') { van.engine = 'starting'; van.engineT = 0; }
}

export type CallResult = { ok: true; job: CrewJob } | { ok: false; reason: string };

/** Send the crew to `spot`. The van and its crew are added to `units`. */
export function callCleanup(c: Cleanup, units: Unit[], spot: Pt): CallResult {
  const why = cleanupBlocked(c, units);
  if (why) return { ok: false, reason: why };
  const path = planDrive(VAN_SPAWN, spot, c.opts);
  if (!path) return { ok: false, reason: 'The cleanup van can\'t drive anywhere near there.' };
  const newId = () => Math.max(nextId(units), c.lastId + 1);
  const van = makeUnit(newId(), 'cleanupVan', VAN_SPAWN.x, VAN_SPAWN.y, 'service');
  van.heading = 0; units.push(van); c.lastId = van.id;
  const job: CrewJob = { id: van.id, vanId: van.id, spot: { ...spot }, phase: 'driving', workers: [], loaded: [], claimed: new Set(),
    skipBodies: new Set(), claimedBlobs: new Set(), skipBlobs: new Set(), doors: 0, swept: 0, replan: 1, t: 0 };
  for (let i = 0; i < c.opts.crew; i++) {
    const w = makeUnit(newId(), 'cleaner', van.x, van.y, 'service');
    w.vehicle = van.id; van.crew.push(w.id); units.push(w); c.lastId = w.id;
    job.workers.push({ id: w.id, task: 'free', body: null, patch: null, goal: null, t: 0, nav: { target: null, retry: 0 } });
  }
  driveAlong(van, path.length ? path : [{ x: van.x + 1, y: van.y }]);
  c.jobs.push(job);
  return { ok: true, job };
}

const inArea = (job: CrewJob, p: Pt, r: number) => Math.hypot(p.x - job.spot.x, p.y - job.spot.y) <= r;
const isWorker = (job: CrewJob, id: number) => job.workers.some(w => w.id === id);

/** Bodies in the area nobody is on yet. */
function freeBodies(job: CrewJob, units: Unit[], r: number) {
  return units.filter(u => isBody(u) && inArea(job, u, r) && !job.claimed.has(u.id) && !job.skipBodies.has(u.id) && !isWorker(job, u.id));
}
/** Under the van's body (nobody can sweep there while it is parked on it). */
export function underVan(van: Unit, p: Pt, pad = 3): boolean {
  const c = Math.cos(van.heading), s = Math.sin(van.heading), dx = p.x - van.x, dy = p.y - van.y;
  return Math.abs(dx * c + dy * s) <= VAN.length / 2 + pad && Math.abs(-dx * s + dy * c) <= VAN.width / 2 + pad;
}

/** Blood in the area nobody is sweeping yet (and not under the van). */
function freeBlobs(job: CrewJob, blood: Blood, r: number, van?: Unit) {
  return bloodWithin(blood, job.spot, r).filter(b => b.alpha > 0 && !job.claimedBlobs.has(b) && !job.skipBlobs.has(b) && !(van && underVan(van, b)));
}

/** Anything left to clear in the area: a body or some blood. */
export const hasWork = (job: CrewJob, units: Unit[], blood: Blood, r = CLEANUP.radius, van?: Unit) =>
  freeBodies(job, units, r).length > 0 || freeBlobs(job, blood, r, van).length > 0;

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
function makePatch(job: CrewJob, blood: Blood, from: Pt, opts: typeof CLEANUP, van: Unit): Patch | null {
  const free = freeBlobs(job, blood, opts.radius, van);
  const first = nearest(free, from);
  if (!first) return null;
  const blobs = free.filter(b => Math.hypot(b.x - first.x, b.y - first.y) <= opts.patchR);
  const at = { x: blobs.reduce((s, b) => s + b.x, 0) / blobs.length, y: blobs.reduce((s, b) => s + b.y, 0) / blobs.length };
  return { at, stand: beside(at, from, 9, van), blobs, alpha0: blobs.map(b => b.alpha), t: 0 };
}

function release(job: CrewJob, w: Worker, units: Unit[]) {
  if (w.body !== null) {
    job.claimed.delete(w.body);
    const b = units.find(u => u.id === w.body);
    if (b && b.vehicle === null) b.scripted = false; // dropped where it was
  }
  if (w.patch) for (const b of w.patch.blobs) job.claimedBlobs.delete(b);
  w.task = 'free'; w.body = null; w.patch = null; w.goal = null; w.t = 0; w.nav.target = null;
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
    const body = nearest(freeBodies(job, units, o.radius), u);
    if (body) {
      job.claimed.add(body.id);
      w.task = 'toBody'; w.body = body.id; w.goal = beside(body, u, body.r + u.r + 1, van); w.t = 0;
      return null;
    }
    // sweep only once every body is in the van
    if (job.workers.some(x => x.task === 'toBody' || x.task === 'lift' || x.task === 'carry' || x.task === 'load')) {
      w.goal ??= beside(rearSpot(van), u, 16);       // wait by the doors
      walkTo(u, w.nav, w.goal, dt);
      return null;
    }
    const p = makePatch(job, blood, u, o, van);
    w.goal = null;
    if (p) {
      for (const b of p.blobs) job.claimedBlobs.add(b);
      w.task = 'toPatch'; w.patch = p; w.goal = p.stand; w.t = 0;
    }
    return null;
  }
  if (w.task === 'toBody' || w.task === 'lift' || w.task === 'carry' || w.task === 'load') {
    const body = w.body === null ? undefined : byId.get(w.body);
    const still = body && body.hp <= 0 && body.vehicle === null && (w.task !== 'toBody' || isBody(body));
    if (!body || !still) { release(job, w, units); return null; }
    if (w.task === 'toBody') {
      walkTo(u, w.nav, w.goal!, dt);
      if (standing(u, w.goal!)) { w.task = 'lift'; w.t = 0; }
      else if (w.t > o.giveUp) { job.skipBodies.add(body.id); release(job, w, units); }
      return null;
    }
    if (w.task === 'lift') {
      face(u, Math.atan2(body.y - u.y, body.x - u.x), dt);
      if (w.t >= o.liftTime) { body.scripted = true; w.task = 'carry'; w.t = 0; w.goal = rearSpot(van); }
      return null;
    }
    if (w.task === 'carry') {
      u.speedMul = o.dragMul;
      w.goal = rearSpot(van);
      walkTo(u, w.nav, w.goal, dt);
      drag(body, u);
      if (standing(u, w.goal)) { w.task = 'load'; w.t = 0; }
      return null;
    }
    // load: turn to the doors, heave it in
    u.speedMul = 1;
    face(u, van.heading, dt);
    drag(body, u);
    if (w.t >= o.loadTime) {
      body.scripted = false; body.vehicle = van.id; body.x = van.x; body.y = van.y; // in the back (not a seat: it rides along)
      job.loaded.push(body.id); job.claimed.delete(body.id);
      w.task = 'free'; w.body = null; w.goal = null; w.t = 0;
      return 'loaded';
    }
    return null;
  }
  // toPatch / sweep
  const p = w.patch!;
  if (w.task === 'toPatch') {
    walkTo(u, w.nav, p.stand, dt);
    if (standing(u, p.stand)) { w.task = 'sweep'; w.t = 0; }
    else if (w.t > o.giveUp) { for (const b of p.blobs) job.skipBlobs.add(b); release(job, w, units); }
    return null;
  }
  face(u, Math.atan2(p.at.y - u.y, p.at.x - u.x), dt);
  p.t += dt;
  const k = Math.min(1, p.t / o.sweepTime);
  p.blobs.forEach((b, i) => { b.alpha = p.alpha0[i] * (1 - k); });
  touchBlood(blood);
  if (k < 1) return null;
  removeBlood(blood, p.blobs);
  for (const b of p.blobs) job.claimedBlobs.delete(b);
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
        if (!van.path.length && van.speedNow < 1) {     // there (or as near as it gets): crew out
          van.unload = true; setPhase('unloading'); ev('arrived');
        }
        break;
      }
      case 'unloading': {
        if (van.crew.length) break;                     // unloads once the van has rolled to a stop
        if (hasWork(job, units, blood, o.radius, van)) { setPhase('working'); break; }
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
          if (!able(u) || u.vehicle !== null) { if (w.task !== 'free') release(job, w, units); continue; }
          const k = work(job, w, u, van, byId, units, blood, dt, c);
          if (k) ev(k);
        }
        const busy = job.workers.some(w => w.task !== 'free' && able(byId.get(w.id)));
        if (!busy && !hasWork(job, units, blood, o.radius, van)) setPhase('boarding');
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
          driveAlong(van, findPath(van.x, van.y, van.r, VAN_SPAWN.x, VAN_SPAWN.y, 'vehicle') ?? []);
        }
        break;
      }
      case 'leaving': {
        if (!van.path.length && van.speedNow < 1 && job.replan <= 0 && van.crew.length) {
          driveAlong(van, findPath(van.x, van.y, van.r, VAN_SPAWN.x, VAN_SPAWN.y, 'vehicle') ?? []);
          job.replan = 1;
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
