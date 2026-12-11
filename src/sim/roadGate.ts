/**
 * The sliding metal gate across the road on the town side of the wall, a few rows south of the barrier.
 * It is the player's control over the road: closed, no vehicle gets through into town. Cars still queue
 * and are checked in the stopping zone north of the barrier, but a cleared car waits there until the gate
 * opens. The boom barrier runs itself (see src/sim/traffic.ts). People on foot keep to the footpath and are not affected.
 * The gate panel slides east into a pocket on the verge over two seconds. It is closed to vehicles from
 * the moment it starts to close, and opens to them once it is fully aside. It won't close on a vehicle
 * standing in its row.
 * Pure logic, no Phaser.
 */
import { TS, GATE_X0, GATE_X1, SLIDE_Y } from '../config';
import { setVehicleBlock } from '../world/map';
import { isVehicle, onMap, replanVehicles, type Unit } from './units';

export interface RoadGate {
  open: boolean;     // where it is heading
  k: number;         // 0 = shut across the road .. 1 = fully slid aside
  blocking: boolean; // closed to vehicles right now
}

export const SLIDE_TIME = 2;
export const SLIDE_CELLS: [number, number][] = [];
for (let x = GATE_X0; x <= GATE_X1; x++) SLIDE_CELLS.push([x, SLIDE_Y]);
/** The rail the panel runs on (world px): across the road, and on into the pocket on the east verge. */
export const RAIL = { x0: GATE_X0 * TS, x1: (GATE_X1 + 1) * TS, y: SLIDE_Y * TS + TS / 2 };
export const PANEL_LEN = RAIL.x1 - RAIL.x0;

export function createRoadGate(open = true): RoadGate {
  const g: RoadGate = { open, k: open ? 1 : 0, blocking: !open };
  setVehicleBlock(SLIDE_CELLS, !open);
  return g;
}

function setBlocking(g: RoadGate, on: boolean) {
  if (g.blocking === on) return;
  g.blocking = on;
  setVehicleBlock(SLIDE_CELLS, on);
}

/** A vehicle in (or poking into) the gate's row: it can't close on it. */
export function vehicleInSlide(units: Unit[]): Unit | null {
  const y0 = SLIDE_Y * TS, y1 = y0 + TS;
  return units.find(u => isVehicle(u) && onMap(u) && u.x + u.r > RAIL.x0 && u.x - u.r < RAIL.x1 && u.y + u.r > y0 && u.y - u.r < y1) ?? null;
}

export type SlideResult = 'opening' | 'closing' | 'blocked';

export function toggleRoadGate(g: RoadGate, units: Unit[]): SlideResult {
  if (g.open) {
    if (vehicleInSlide(units)) return 'blocked';
    g.open = false;
    setBlocking(g, true);
    replanVehicles(units);
    return 'closing';
  }
  g.open = true;
  return 'opening';
}

export function updateRoadGate(g: RoadGate, units: Unit[], dt: number) {
  const target = g.open ? 1 : 0;
  if (g.k === target) return;
  g.k = g.open ? Math.min(1, g.k + dt / SLIDE_TIME) : Math.max(0, g.k - dt / SLIDE_TIME);
  if (g.open && g.k >= 1 && g.blocking) { setBlocking(g, false); replanVehicles(units); }
}

/** Is world point (x, y) on the gate panel or its posts, within `pad` px? For taps. */
export function hitRoadGate(g: RoadGate, x: number, y: number, pad: number): boolean {
  const x0 = RAIL.x0 + PANEL_LEN * g.k - 8, x1 = RAIL.x1 + PANEL_LEN * g.k + 8;
  return x >= Math.min(x0, RAIL.x0 - 8) - pad && x <= x1 + pad && Math.abs(y - RAIL.y) <= 8 + pad;
}

/** Take the gate away (frees its cells). For tests and resets. */
export function removeRoadGate(g: RoadGate) { setBlocking(g, false); }
