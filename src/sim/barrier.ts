/**
 * The boom barrier on the road at the border gate. Down, it stops vehicles; people on foot duck under
 * it. It swings up or down over a second. It is closed to vehicles until it is fully up, and it won't
 * come down on a vehicle that is standing in the gate.
 * Pure logic, no Phaser: the scene draws the arm from `angle()`.
 */
import { TS, GATE_X0, GATE_X1, BARRIER_Y } from '../config';
import { setVehicleBlock } from '../world/map';
import type { Pt } from './pathfinding';
import { isVehicle, onMap, replanVehicles, type Unit } from './units';

export interface Barrier {
  open: boolean;    // where it is heading: up (open) or down (closed)
  k: number;        // 0 = down across the road .. 1 = fully up
  blocking: boolean; // currently closed to vehicles
  paths: boolean;    // whether `blocking` also closes its cells to vehicle pathfinding (see createBarrier)
}

export const SWING_TIME = 1.1; // s for a full swing
export const GATE_CELLS: [number, number][] = [];
for (let x = GATE_X0; x <= GATE_X1; x++) GATE_CELLS.push([x, BARRIER_Y]);

/** Hinge on the west post; the arm reaches across the gate to the east post. */
export const PIVOT: Pt = { x: GATE_X0 * TS - 2, y: BARRIER_Y * TS + 8 };
export const ARM_LEN = (GATE_X1 + 1 - GATE_X0) * TS;

/**
 * Seen from above, a boom swinging up toward the camera keeps pointing across the road but looks
 * shorter: this is how far it reaches across, in px (full length down, a short stub when up).
 */
export const reach = (b: Barrier) => Math.max(8, ARM_LEN * Math.cos(b.k * (Math.PI / 2)));

/**
 * `paths` false: an automatic boom that only shows and signals (the road's sliding gate is what really
 * stops vehicles; the boom lifts by itself for whatever is let through).
 */
export function createBarrier(open = true, paths = true): Barrier {
  const b: Barrier = { open, k: open ? 1 : 0, blocking: !open, paths };
  setVehicleBlock(GATE_CELLS, paths && !open); // set either way: a new barrier owns the gate row
  return b;
}

function setBlocking(b: Barrier, on: boolean) {
  if (b.blocking === on) return;
  b.blocking = on;
  if (b.paths) setVehicleBlock(GATE_CELLS, on);
}

/** A vehicle standing in (or poking into) the gate row: the arm can't come down on it. */
export function vehicleInGate(units: Unit[]): Unit | null {
  const y0 = BARRIER_Y * TS, y1 = y0 + TS, x0 = GATE_X0 * TS, x1 = (GATE_X1 + 1) * TS;
  return units.find(u => isVehicle(u) && onMap(u) &&
    u.x + u.r > x0 && u.x - u.r < x1 && u.y + u.r > y0 && u.y - u.r < y1) ?? null;
}

export type ToggleResult = 'opening' | 'closing' | 'blocked';

/** Raise or lower it. Lowering is refused while a vehicle is in the gate. */
export function toggleBarrier(b: Barrier, units: Unit[]): ToggleResult {
  if (b.open) {
    if (vehicleInGate(units)) return 'blocked';
    b.open = false;
    setBlocking(b, true); // closed to vehicles the moment it starts to come down
    replanVehicles(units);
    return 'closing';
  }
  b.open = true;
  return 'opening';
}

export function updateBarrier(b: Barrier, units: Unit[], dt: number) {
  const target = b.open ? 1 : 0;
  if (b.k === target) return;
  const step = dt / SWING_TIME;
  b.k = b.open ? Math.min(1, b.k + step) : Math.max(0, b.k - step);
  if (b.open && b.k >= 1 && b.blocking) { setBlocking(b, false); replanVehicles(units); } // fully up: the road is open
}

/** Is world point (x, y) on the barrier (its post or arm), within `pad` px? For taps. */
export function hitBarrier(b: Barrier, x: number, y: number, pad: number): boolean {
  const ex = PIVOT.x + Math.max(reach(b), 14); // the post is always a target, even with the arm up
  const nx = Math.max(PIVOT.x - 8, Math.min(ex, x));
  return Math.hypot(x - nx, y - PIVOT.y) <= 6 + pad;
}

/** Take the barrier away entirely (frees its cells). For tests and resets. */
export function removeBarrier(b: Barrier) { setBlocking(b, false); }
