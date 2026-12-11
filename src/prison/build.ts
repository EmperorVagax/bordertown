import { TS } from '../config';
import { canAfford, transact, formatMoney, type Economy } from '../economy/economy';
import { addCell, cellRect, type Prison } from './prison';

/**
 * Building more prison cells. The prison starts with a couple of cells (PRISON_LAYOUT.startCells) and
 * room for more; the player buys them one at a time, west to east, through the prison's radial menu.
 */
export const CELL_COST = 50;

/** Why another cell can't be built now, or null if it can. */
export function buildBlocked(p: Prison, eco: Economy): string | null {
  if (p.cells.length >= p.layout.maxCells) return `All ${p.layout.maxCells} cells are built`;
  if (!canAfford(eco, CELL_COST)) return `Not enough money: a cell costs ${formatMoney(CELL_COST)}`;
  return null;
}

/** Pay for and build the next cell. Returns why not, or null once it is built (ready for a prisoner at once). */
export function buildCell(p: Prison, eco: Economy): string | null {
  const why = buildBlocked(p, eco);
  if (why) return why;
  const r = cellRect(p.cells.length, p.layout);
  addCell(p);
  transact(eco, -CELL_COST, 'construction', { at: { x: (r.x0 + r.x1) / 2, y: p.layout.y * TS + TS }, note: `Prison cell ${p.cells.length}` });
  return null;
}
