/**
 * Getting un-stuck: a unit that is walking somewhere but has stopped making progress (snagged on a tree
 * or rock corner, or standing inside one) first tries a short detour to a free spot nearby, then hops
 * to a free spot closer to its goal. Pure logic; use `steer` to choose what to hand to `walkTo`.
 */
import { TS } from '../config';
import { cellCenter } from '../world/map';
import { canStand, freeCellsNear, type Pt } from './pathfinding';
import type { Unit } from './units';

export const UNSTICK = {
  still: 1.5,      // s without moving before it counts as stuck
  moved: 5,        // px/s of movement that counts as progress
  detourT: 2.5,    // s a detour may take before it is dropped
  hopAfter: 3,     // detours that fail before it hops to a free spot instead
  arrive: 8,       // px from the goal: close enough, never stuck
};

export interface Unstick { x: number; y: number; still: number; tries: number; detour: Pt | null; detourT: number }
export const newUnstick = (): Unstick => ({ x: NaN, y: NaN, still: 0, tries: 0, detour: null, detourT: 0 });

/** The nearest spot where a unit of radius `r` can stand, to (x, y); the point itself when it can. */
export function nearestStand(x: number, y: number, r: number): Pt {
  if (canStand(x, y, r)) return { x, y };
  for (const [cx, cy] of freeCellsNear(x, y, 24)) {
    const p = { x: cellCenter(cx), y: cellCenter(cy) };
    if (canStand(p.x, p.y, r)) return p;
  }
  return { x, y };
}

/**
 * Where `u` should be walking this tick to reach `goal`: the goal itself, or a detour while it is stuck.
 * Call every tick the unit is meant to be walking, and hand the result to `walkTo`.
 */
export function steer(u: Unit, st: Unstick, goal: Pt, dt: number, rnd: () => number = Math.random): Pt {
  if (!canStand(u.x, u.y, u.r)) { const p = nearestStand(u.x, u.y, u.r); u.x = p.x; u.y = p.y; u.path = []; st.still = 0; } // inside an obstacle
  const moved = Math.hypot(u.x - st.x, u.y - st.y);
  st.x = u.x; st.y = u.y;
  if (Math.hypot(goal.x - u.x, goal.y - u.y) <= UNSTICK.arrive) { st.still = 0; st.detour = null; return goal; }
  st.still = moved > UNSTICK.moved * dt ? 0 : st.still + dt;
  if (st.detour) {
    st.detourT += dt;
    if (Math.hypot(st.detour.x - u.x, st.detour.y - u.y) <= UNSTICK.arrive || st.detourT > UNSTICK.detourT) st.detour = null;
    else if (st.still <= UNSTICK.still) return st.detour;
  }
  if (st.still > UNSTICK.still) {
    st.still = 0; st.tries++;
    const near = freeCellsNear(u.x, u.y, 12).map(([cx, cy]) => ({ x: cellCenter(cx), y: cellCenter(cy) }))
      .filter(p => canStand(p.x, p.y, u.r) && Math.hypot(p.x - u.x, p.y - u.y) >= TS * 0.9);
    if (!near.length) return goal;
    if (st.tries > UNSTICK.hopAfter) { // detours are not working: hop to the free spot closest to the goal
      const p = near.reduce((a, b) => Math.hypot(b.x - goal.x, b.y - goal.y) < Math.hypot(a.x - goal.x, a.y - goal.y) ? b : a);
      u.x = p.x; u.y = p.y; u.path = []; st.tries = 0; st.detour = null;
      return goal;
    }
    st.detour = near[Math.floor(rnd() * near.length) % near.length]; st.detourT = 0; u.path = [];
    return st.detour;
  }
  return goal;
}
