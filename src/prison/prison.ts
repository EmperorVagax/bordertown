import { TS } from '../config';
import type { Pt } from '../sim/pathfinding';

/**
 * The town prison: one of the town buildings, drawn without a roof (like the booth) so you can see
 * inside. A corridor runs along its north side, from the entrance in the north wall, and the cells
 * open off it side by side, one person each, with a barred door that slides open and shut. Each cell
 * has a bunk along its west wall and room to pace about (see life.ts).
 *
 * The building has room for `maxCells` cells; it starts with `startCells` built and the player pays to
 * build the rest one at a time (see build.ts). The slots not yet built are walled off from the corridor.
 *
 * Everything about the building is in PRISON_LAYOUT (cells, not px). The map makes it solid like any
 * building; people only go in on a scripted walk (see detention.ts), so nobody wanders in.
 */
export interface PrisonLayout {
  x: number; y: number; w: number; h: number; // footprint in cells
  entranceX: number;                          // column of the doorway in the north wall
  maxCells: number;                           // prison cells the building has room for, side by side
  startCells: number;                         // built at the start of the game
}
export const PRISON_LAYOUT: PrisonLayout = { x: 13, y: 26, w: 8, h: 4, entranceX: 13, maxCells: 5, startCells: 2 };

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
  cells: Cell[];           // the cells built so far, in order from the west; never shrinks
}

const newCell = (index: number): Cell => ({ index, occupant: null, reserved: null, door: 0, doorOpen: false });
export function createPrison(layout: PrisonLayout = PRISON_LAYOUT): Prison {
  return { layout, cells: Array.from({ length: layout.startCells }, (_, i) => newCell(i)) };
}
/** Add the next cell, if there is room for one. Returns it, or null when every slot is built. */
export function addCell(p: Prison): Cell | null {
  if (p.cells.length >= p.layout.maxCells) return null;
  const c = newCell(p.cells.length);
  p.cells.push(c);
  return c;
}

const cc = (c: number) => c * TS + TS / 2;
/** Thickness in px of the outer walls and of the walls between cells. */
export const WALL = 5, DIVIDER = 4;
/** Width in px of one cell slot (wall to wall). */
export const cellWidth = (l: PrisonLayout = PRISON_LAYOUT) => l.w * TS / l.maxCells;
/** y in px of the line the cell doors run along (the corridor's south edge). */
const doorY = (l: PrisonLayout) => (l.y + 1) * TS;
/** Cell `i`'s floor, in px, inside its walls (the door is on its north side, at y0). */
export function cellRect(i: number, l: PrisonLayout = PRISON_LAYOUT) {
  const w = cellWidth(l), left = l.x * TS + i * w;
  return { x0: left + (i === 0 ? WALL : DIVIDER / 2), x1: left + w - (i === l.maxCells - 1 ? WALL : DIVIDER / 2), y0: doorY(l), y1: (l.y + l.h) * TS - WALL };
}
/** The bunk in cell `i`, along its west wall at the back. */
export function bunkRect(i: number, l: PrisonLayout = PRISON_LAYOUT) {
  const r = cellRect(i, l);
  return { x0: r.x0 + 2, x1: r.x0 + 15, y0: r.y1 - 40, y1: r.y1 - 2 };
}
/** The bucket in cell `i`, in its south-east corner. */
export function bucketSpot(i: number, l: PrisonLayout = PRISON_LAYOUT): Pt { const r = cellRect(i, l); return { x: r.x1 - 6, y: r.y1 - 6 }; }

/** Standing spot just outside the entrance, on open ground north of the building. */
export const doorOutside = (l: PrisonLayout = PRISON_LAYOUT): Pt => ({ x: cc(l.entranceX), y: cc(l.y - 1) });
/** Just inside the doorway, in the corridor. */
export const doorInside = (l: PrisonLayout = PRISON_LAYOUT): Pt => ({ x: cc(l.entranceX), y: l.y * TS + TS / 2 });
/** In the corridor, in front of cell `i`'s door. */
export const cellFront = (i: number, l: PrisonLayout = PRISON_LAYOUT): Pt => { const r = cellRect(i, l); return { x: (r.x0 + r.x1) / 2, y: l.y * TS + TS / 2 }; };
/** Where a prisoner stands inside cell `i`, just in from the door (where they are locked in). */
export const cellSpot = (i: number, l: PrisonLayout = PRISON_LAYOUT): Pt => { const r = cellRect(i, l); return { x: (r.x0 + r.x1) / 2 + 4, y: r.y0 + 16 }; };
/** The cell door's opening, in px: a line along the top of cell `i`. */
export const cellDoorLine = (i: number, l: PrisonLayout = PRISON_LAYOUT) => { const r = cellRect(i, l); return { x0: r.x0 + 2, x1: r.x1 - 2, y: doorY(l) }; };

export const freeCell = (p: Prison): Cell | undefined => p.cells.find(c => c.occupant === null && c.reserved === null);
export const isFull = (p: Prison) => !freeCell(p);
export const cellOf = (p: Prison, prisonerId: number): Cell | undefined => p.cells.find(c => c.occupant === prisonerId || c.reserved === prisonerId);

/** Slide every door toward where it is heading. */
export function updateDoors(p: Prison, dt: number) {
  for (const c of p.cells) c.door = c.doorOpen ? Math.min(1, c.door + dt / PRISON.doorTime) : Math.max(0, c.door - dt / PRISON.doorTime);
}

/** Which cell slot's floor is under world point (x, y) (built or not), or -1. */
export function slotAt(l: PrisonLayout, x: number, y: number): number {
  if (y < doorY(l) || y >= (l.y + l.h) * TS || x < l.x * TS || x >= (l.x + l.w) * TS) return -1;
  return Math.min(l.maxCells - 1, Math.floor((x - l.x * TS) / cellWidth(l)));
}
/** Inside the prison's footprint. */
export const inPrison = (l: PrisonLayout, x: number, y: number) => x >= l.x * TS && x < (l.x + l.w) * TS && y >= l.y * TS && y < (l.y + l.h) * TS;

/** The occupied cell whose floor is under world point (x, y), if any. */
export function cellAt(p: Prison, x: number, y: number): Cell | undefined {
  const c = p.cells[slotAt(p.layout, x, y)];
  return c && c.occupant !== null ? c : undefined;
}

// What can be done with a prisoner (deport, detain, later release, execute, ...) lives in actions.ts.
// Building more cells is in build.ts; what prisoners do in their cells is in life.ts.
