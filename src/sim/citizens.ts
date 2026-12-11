import { TS } from '../config';
import { canStand, findPath, type Pt } from './pathfinding';
import type { Unit } from './units';

/**
 * Wandering townsfolk. Deliberately simple: stand around for a few seconds, pick a random
 * standable spot a few cells away (inside the town), walk there, repeat.
 */

/** The town, in cells: south of the border with a clear buffer before the wall, north of the tree line. */
export const TOWN = { x0: 6, y0: 24, x1: 57, y1: 35 };
const WANDER_RADIUS = 5 * TS; // how far one stroll goes, at most (px)
const IDLE_MIN = 2, IDLE_MAX = 6; // seconds standing around between strolls

/** Where the citizens start (cell coordinates): along the town's streets, clear of buildings. */
export const CITIZEN_SPAWNS: [number, number][] = [[18, 30], [30, 28], [32, 33], [43, 30], [19, 34], [45, 34]];

/** Inside the town, at least `margin` px from its edge. */
export const inTown = (x: number, y: number, margin = 0) =>
  x >= TOWN.x0 * TS + margin && x <= (TOWN.x1 + 1) * TS - margin && y >= TOWN.y0 * TS + margin && y <= (TOWN.y1 + 1) * TS - margin;

export interface Wander {
  idle: number;        // seconds left before the next stroll
  rnd: () => number;   // where its choices come from (seeded in tests, so runs repeat exactly)
}

export const newWander = (rnd: () => number = Math.random): Wander => ({ idle: IDLE_MIN + rnd() * (IDLE_MAX - IDLE_MIN), rnd });

/** A random reachable spot near (x, y) inside the town, as a path; null if none found this time. */
export function pickStroll(x: number, y: number, r: number, rnd: () => number = Math.random): Pt[] | null {
  for (let tries = 0; tries < 8; tries++) {
    const a = rnd() * Math.PI * 2, d = TS + rnd() * (WANDER_RADIUS - TS);
    const tx = x + Math.cos(a) * d, ty = y + Math.sin(a) * d;
    if (!inTown(tx, ty, r) || !canStand(tx, ty, r)) continue; // keep clear of the edge: a walk curves a little as it turns
    const path = findPath(x, y, r, tx, ty);
    // the smoothed path is straight lines between its points, and the town is a box, so checking the points is enough.
    // findPath leaves out the start already (so a citizen shoved just outside can still walk back in); a stroll in
    // open ground is a single point, the destination
    if (path?.length && path.every(p => inTown(p.x, p.y))) return path;
  }
  return null;
}

/** One tick of a citizen's routine. Call only while it has nowhere to go (empty path). */
export function updateWander(u: Unit, dt: number, rnd?: () => number) {
  const w = u.wander!;
  rnd ??= w.rnd;
  w.idle -= dt;
  if (w.idle > 0) return;
  const path = pickStroll(u.x, u.y, u.r, rnd);
  if (path) { u.path = path; u.stuck = 0; u.bestD = Infinity; u.noProg = 0; }
  w.idle = path ? IDLE_MIN + rnd() * (IDLE_MAX - IDLE_MIN) : 0.5; // after arriving, stand a while; on a miss, try again soon
}
