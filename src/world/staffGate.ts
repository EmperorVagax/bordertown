import { TS, STAFF_X, WALL_Y0 } from '../config';
import type { Unit } from '../sim/units';
import { onMap, layerOf } from '../sim/units';

/**
 * The metal gate in the wall on the staff path. Whether someone can pass is the map's business (the
 * gate cells are open to staff only, see map.ts); this is how it looks: it swings open when a ranger
 * or guard comes near and shuts again behind them.
 */
export const STAFF_GATE = {
  x: STAFF_X * TS, y: WALL_Y0 * TS, w: TS, h: TS * 2, // the gap in the wall it closes
  openWithin: 1.6 * TS,  // px from the gap's centre at which it opens for staff
  swing: 0.5,            // s to swing fully open or shut
};

export interface StaffGate { k: number; open: boolean } // k: 0 shut .. 1 open
export const createStaffGate = (): StaffGate => ({ k: 0, open: false });

export function updateStaffGate(g: StaffGate, units: Unit[], dt: number) {
  const cx = STAFF_GATE.x + STAFF_GATE.w / 2, cy = STAFF_GATE.y + STAFF_GATE.h / 2;
  g.open = units.some(u => onMap(u) && layerOf(u) === 'staff' && Math.hypot(u.x - cx, u.y - cy) <= STAFF_GATE.openWithin);
  g.k = g.open ? Math.min(1, g.k + dt / STAFF_GATE.swing) : Math.max(0, g.k - dt / STAFF_GATE.swing);
}
