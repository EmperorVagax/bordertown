/**
 * Line of fire: can a bullet travel from A to B, or is something solid in the way?
 *
 * What blocks is data (`COVER`): trees, rocks, buildings, the booth and vehicles do; the border wall
 * is low enough to shoot over, the road barrier's thin boom is shot past (flip `COVER.barrier` to
 * change that), and people do not block (for now). Shapes come from the map (circles for trees and
 * rocks, rectangles for buildings and the booth), from units (a vehicle's hull, turned with it) and
 * from anything registered with `registerCover` (e.g. the barrier arm, which moves).
 */
import { TS, BOOTH_X, BOOTH_Y } from '../config';
import { world, cellCenter } from '../world/map';
import { TYPES } from '../sim/templates';
import type { Pt } from '../sim/pathfinding';
import type { Unit } from '../sim/units';

export type CoverKind = 'tree' | 'rock' | 'building' | 'booth' | 'vehicle' | 'barrier';

/** Which kinds of object stop bullets. Flip one to false to make it shoot-through. */
export const COVER: Record<CoverKind, boolean> = {
  tree: true, rock: true, building: true, booth: true, vehicle: true,
  barrier: false, // a thin boom: bullets pass over and under it, like people ducking under
};

/** A vehicle's hull in its own frame (x forward, y right), world px: the jeep body plus tyres. */
export const VEHICLE_HULL = { x0: -20, y0: -13, x1: 19, y1: 13 };

export interface Blocker { kind: CoverKind; x: number; y: number }

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export type Shape =
  | { kind: CoverKind; circle: { x: number; y: number; r: number } }
  | { kind: CoverKind; rect: Rect };

/** Moving or switchable cover owned by other systems (e.g. the barrier arm): asked for shapes on each check. */
const providers = new Map<string, () => Shape[]>();
export function registerCover(id: string, shapes: () => Shape[]) { providers.set(id, shapes); }
export function unregisterCover(id: string) { providers.delete(id); }

/** Static cover from the map, built once. */
const STATIC: Shape[] = [
  ...world.trees.map(t => ({ kind: (t.rock ? 'rock' : 'tree') as CoverKind, circle: { x: cellCenter(t.x), y: cellCenter(t.y), r: t.r } })),
  ...world.buildings.map(b => ({ kind: 'building' as CoverKind, rect: { x0: b.x * TS, y0: b.y * TS, x1: (b.x + b.w) * TS, y1: (b.y + b.h) * TS } })),
  { kind: 'booth', rect: { x0: BOOTH_X * TS + 3, y0: BOOTH_Y * TS + 3, x1: (BOOTH_X + 1) * TS - 3, y1: (BOOTH_Y + 2) * TS - 3 } },
];

/** Does segment a->b pass within r of point c? */
export function segmentHitsCircle(a: Pt, b: Pt, c: Pt, r: number): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(a.x + dx * t - c.x, a.y + dy * t - c.y) < r;
}

/** Does segment a->b cross the axis-aligned rectangle? (slab test) */
export function segmentHitsRect(a: Pt, b: Pt, r: { x0: number; y0: number; x1: number; y1: number }): boolean {
  let t0 = 0, t1 = 1;
  const d = { x: b.x - a.x, y: b.y - a.y };
  for (const [p, dp, lo, hi] of [[a.x, d.x, r.x0, r.x1], [a.y, d.y, r.y0, r.y1]] as const) {
    if (Math.abs(dp) < 1e-9) { if (p < lo || p > hi) return false; continue; }
    let ta = (lo - p) / dp, tb = (hi - p) / dp;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

/** Does segment a->b cross the vehicle's hull (an oriented rectangle that turns with it)? */
export function segmentHitsHull(a: Pt, b: Pt, v: { x: number; y: number; heading: number }, hull: Rect = VEHICLE_HULL): boolean {
  const c = Math.cos(-v.heading), s = Math.sin(-v.heading);
  const local = (p: Pt) => ({ x: (p.x - v.x) * c - (p.y - v.y) * s, y: (p.x - v.x) * s + (p.y - v.y) * c });
  return segmentHitsRect(local(a), local(b), hull);
}

/**
 * The first thing (nearest to `from`) that blocks a shot from `from` to `to`, or null if clear.
 * `units` supplies moving cover (vehicles); ids in `ignore` (shooter, target) never block.
 */
export function blockerBetween(from: Pt, to: Pt, units: Unit[] = [], ignore: number[] = []): Blocker | null {
  let best: Blocker | null = null, bd = Infinity;
  const consider = (kind: CoverKind, x: number, y: number) => {
    const d = Math.hypot(x - from.x, y - from.y);
    if (d < bd) { bd = d; best = { kind, x, y }; }
  };
  const test = (s: Shape) => {
    if (!COVER[s.kind]) return;
    if ('circle' in s) { if (segmentHitsCircle(from, to, s.circle, s.circle.r)) consider(s.kind, s.circle.x, s.circle.y); }
    else if (segmentHitsRect(from, to, s.rect)) consider(s.kind, (s.rect.x0 + s.rect.x1) / 2, (s.rect.y0 + s.rect.y1) / 2);
  };
  STATIC.forEach(test);
  for (const p of providers.values()) p().forEach(test);
  if (COVER.vehicle) for (const u of units) {
    if (u.vehicle !== null || TYPES[u.type].seats === 0 || ignore.includes(u.id)) continue;
    if (segmentHitsHull(from, to, u)) consider('vehicle', u.x, u.y);
  }
  return best;
}

export const hasLineOfFire = (from: Pt, to: Pt, units: Unit[] = [], ignore: number[] = []) =>
  blockerBetween(from, to, units, ignore) === null;
