import type { Unit } from '../sim/units';
import type { Pt } from '../sim/pathfinding';
import { holdIdle, dropIdle, type Idle, type IdleRun } from '../idle/idle';
import { cellRect, bunkRect, type Cell } from './prison';
import { jobFor, type Detention } from './detention';

/**
 * Life in a cell: someone locked up does not just stand by the door. Now and then they pace to
 * another spot, look around, sit on the bunk, lie down and sleep, or light a cigarette (the idle
 * smoke and look-around animations from idle/anims.ts, held here with holdIdle).
 *
 * Pure game logic: it moves the prisoner (they are `scripted`, so the movement sim leaves them alone)
 * and sets `pose` for the renderer. The moment a guard comes for them (any detention job) it lets go:
 * they stand up where they are and the job takes over.
 */
export type Activity = 'stand' | 'walk' | 'look' | 'sit' | 'sleep' | 'smoke';

export const LIFE = {
  walkSpeed: 16,                       // px/s pacing about the cell
  /** relative chance of each activity when the last one ends */
  weights: { walk: 4, stand: 2, look: 2, sit: 2, sleep: 1, smoke: 1.5 } as Record<Activity, number>,
  stand: [2, 5] as [number, number],   // s standing still
  sit: [8, 20] as [number, number],    // s sitting on the bunk
  sleep: [25, 50] as [number, number], // s asleep on the bunk
  firstWait: [1.5, 4] as [number, number], // s at the door after being locked in, before anything else
};

export interface Inmate {
  act: Activity;
  t: number;             // s left of the activity (once there)
  to: Pt | null;         // walking here first
  run: IdleRun | null;   // the held animation (look, smoke)
}
export interface PrisonLife { inmates: Map<number, Inmate> }
export const createLife = (): PrisonLife => ({ inmates: new Map() });

const between = (r: [number, number], rnd: () => number) => r[0] + (r[1] - r[0]) * rnd();

/** Where in cell `i` someone of radius `r` may stand: off the bunk, clear of the walls. */
export function floorSpot(i: number, r: number, rnd: () => number): Pt {
  const c = cellRect(i), b = bunkRect(i);
  const x0 = b.x1 + r, x1 = Math.max(x0, c.x1 - r), y0 = c.y0 + r + 2, y1 = Math.max(y0, c.y1 - r - 2);
  return { x: x0 + (x1 - x0) * rnd(), y: y0 + (y1 - y0) * rnd() };
}
/** Sitting on the edge of the bunk, facing into the cell. */
export const seatSpot = (i: number): Pt => { const b = bunkRect(i); return { x: (b.x0 + b.x1) / 2 + 2, y: b.y0 + 22 }; };
/** Lying on the bunk, head on the pillow. */
export const bedSpot = (i: number): Pt => { const b = bunkRect(i); return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 + 1 }; };

function pick(rnd: () => number): Activity {
  const w = LIFE.weights, ids = Object.keys(w) as Activity[];
  let r = rnd() * ids.reduce((s, k) => s + w[k], 0);
  for (const k of ids) if ((r -= w[k]) < 0) return k;
  return 'stand';
}

/** Step straight toward `to`; true once there. */
function stepTo(u: Unit, to: Pt, dt: number): boolean {
  const dx = to.x - u.x, dy = to.y - u.y, d = Math.hypot(dx, dy);
  if (d <= 1) { u.x = to.x; u.y = to.y; u.speedNow = 0; return true; }
  const s = Math.min(d, LIFE.walkSpeed * dt);
  u.x += dx / d * s; u.y += dy / d * s; u.heading = Math.atan2(dy, dx); u.speedNow = LIFE.walkSpeed;
  u.gaitPhase += Math.PI * s / 14;
  return false;
}

/** Start the next activity for `u` in cell `i`. */
function begin(life: PrisonLife, idle: Idle, u: Unit, i: number, act: Activity, rnd: () => number) {
  const m: Inmate = { act, t: 0, to: null, run: null };
  if (act === 'walk') m.to = floorSpot(i, u.r, rnd);
  else if (act === 'sit') { m.to = seatSpot(i); m.t = between(LIFE.sit, rnd); }
  else if (act === 'sleep') { m.to = bedSpot(i); m.t = between(LIFE.sleep, rnd); }
  else if (act === 'stand') m.t = between(LIFE.stand, rnd);
  else {
    m.run = holdIdle(idle, u, act === 'smoke' ? 'smoke' : rnd() < 0.5 ? 'lookAround' : 'glance', rnd);
    m.t = m.run?.dur ?? 3;
  }
  life.inmates.set(u.id, m);
}

/** Let go of `id`: back on their feet, no animation. */
function stop(life: PrisonLife, idle: Idle, u: Unit | undefined, id: number) {
  life.inmates.delete(id);
  dropIdle(idle, id);
  if (u) { u.pose = undefined; u.speedNow = 0; }
}

/** Advance everyone locked in a cell. Call after updateDetention. */
export function updateLife(life: PrisonLife, det: Detention, units: Unit[], idle: Idle, dt: number, rnd: () => number = Math.random) {
  const byId = new Map(units.map(u => [u.id, u]));
  const here = new Map<number, Cell>();
  for (const c of det.prison.cells) if (c.occupant !== null) here.set(c.occupant, c);
  for (const id of [...life.inmates.keys()]) {
    const u = byId.get(id);
    if (!here.has(id) || !u || u.captive !== 'jailed' || jobFor(det, id) || u.hp <= 0) stop(life, idle, u, id);
  }
  for (const [id, cell] of here) {
    const u = byId.get(id);
    if (!u || u.captive !== 'jailed' || jobFor(det, id) || u.hp <= 0) continue;
    let m = life.inmates.get(id);
    if (!m) { m = { act: 'stand', t: between(LIFE.firstWait, rnd), to: null, run: null }; life.inmates.set(id, m); }
    if (m.to) {
      u.pose = undefined;
      if (!stepTo(u, m.to, dt)) continue;
      m.to = null;
      if (m.act === 'walk') { begin(life, idle, u, cell.index, rnd() < 0.6 ? 'stand' : pick(rnd), rnd); continue; }
      if (m.act === 'sit') { u.pose = 'sit'; u.heading = 0; }
      if (m.act === 'sleep') { u.pose = 'lie'; u.heading = -Math.PI / 2; }
      continue;
    }
    if (m.run) m.run.t += dt;
    m.t -= dt;
    if (m.t > 0) continue;
    // done: get up, put the cigarette out, and find something else to do
    if (m.run) dropIdle(idle, id);
    u.pose = undefined;
    let next = pick(rnd);
    if (next === m.act && next !== 'walk') next = 'walk';
    begin(life, idle, u, cell.index, next, rnd);
  }
}

/** What a prisoner is doing now, or undefined if they are not in a cell (or a guard has them). */
export const activityOf = (life: PrisonLife, id: number): Activity | undefined => life.inmates.get(id)?.act;
