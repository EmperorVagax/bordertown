import { TS } from '../config';
import type { Pt } from '../sim/pathfinding';

/**
 * The town prison: one of the town buildings, drawn without a roof (like the booth) so you can see
 * inside. A corridor runs along its north side, from the entrance in the north wall, and the cells
 * open off it, one person each, with a barred door that slides open and shut.
 *
 * Everything about the building is in PRISON_LAYOUT (cells, not px). The map makes it solid like any
 * building; people only go in on a scripted walk (see detention.ts), so nobody wanders in.
 */
export interface PrisonLayout {
  x: number; y: number; w: number; h: number; // footprint in cells
  entranceX: number;                          // column of the doorway in the north wall
  cells: number;                              // one per column, side by side, south of the corridor
}
export const PRISON_LAYOUT: PrisonLayout = { x: 13, y: 26, w: 4, h: 3, entranceX: 13, cells: 4 };

/** Timings and sizes for the cell doors and the escort, as plain data. */
export const PRISON = {
  doorTime: 0.6,   // s for a cell door to slide fully open or shut
  cuffTime: 1.2,   // s the escort spends cuffing someone on the ground
  walkSpeed: 46,   // px/s for the scripted walk inside the building
  leadGap: 4,      // px between the escort's back and the prisoner they lead
};

export interface Cell {
  index: number;
  occupant: number | null; // the prisoner locked inside
  reserved: number | null; // the prisoner on their way here
  door: number;            // 0 shut .. 1 open
  doorOpen: boolean;       // where the door is heading
}

export interface Prison {
  layout: PrisonLayout;
  cells: Cell[];
}

export function createPrison(layout: PrisonLayout = PRISON_LAYOUT): Prison {
  return { layout, cells: Array.from({ length: layout.cells }, (_, index) => ({ index, occupant: null, reserved: null, door: 0, doorOpen: false })) };
}

const cc = (c: number) => c * TS + TS / 2;
/** Standing spot just outside the entrance, on open ground north of the building. */
export const doorOutside = (l: PrisonLayout = PRISON_LAYOUT): Pt => ({ x: cc(l.entranceX), y: cc(l.y - 1) });
/** Just inside the doorway, in the corridor. */
export const doorInside = (l: PrisonLayout = PRISON_LAYOUT): Pt => ({ x: cc(l.entranceX), y: l.y * TS + TS / 2 });
/** In the corridor, in front of cell `i`'s door. */
export const cellFront = (i: number, l: PrisonLayout = PRISON_LAYOUT): Pt => ({ x: cc(l.x + i), y: l.y * TS + TS / 2 });
/** Where a prisoner stands inside cell `i`. */
export const cellSpot = (i: number, l: PrisonLayout = PRISON_LAYOUT): Pt => ({ x: cc(l.x + i), y: (l.y + 1) * TS + (l.h - 1) * TS / 2 + 4 });
/** The cell door's opening, in px: a line along the top of cell `i`. */
export const cellDoorLine = (i: number, l: PrisonLayout = PRISON_LAYOUT) => ({ x0: (l.x + i) * TS + 4, x1: (l.x + i + 1) * TS - 4, y: (l.y + 1) * TS });

export const freeCell = (p: Prison): Cell | undefined => p.cells.find(c => c.occupant === null && c.reserved === null);
export const isFull = (p: Prison) => !freeCell(p);
export const cellOf = (p: Prison, prisonerId: number): Cell | undefined => p.cells.find(c => c.occupant === prisonerId || c.reserved === prisonerId);

/** Slide every door toward where it is heading. */
export function updateDoors(p: Prison, dt: number) {
  for (const c of p.cells) c.door = c.doorOpen ? Math.min(1, c.door + dt / PRISON.doorTime) : Math.max(0, c.door - dt / PRISON.doorTime);
}

/** The occupied cell whose floor is under world point (x, y), if any. */
export function cellAt(p: Prison, x: number, y: number): Cell | undefined {
  const l = p.layout, cx = Math.floor(x / TS), cy = Math.floor(y / TS);
  if (cy < l.y + 1 || cy >= l.y + l.h || cx < l.x || cx >= l.x + l.cells) return undefined;
  const c = p.cells[cx - l.x];
  return c && c.occupant !== null ? c : undefined;
}

// What can be done with a prisoner (deport, detain, later release, execute, ...) lives in actions.ts.
