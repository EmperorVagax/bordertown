import { isBlockedCell, cellOf } from '../world/map';

/**
 * With your units selected, a tap on open ground is a move order. A tap on solid ground nobody can
 * stand on (a building, the wall, a tree or rock) is nowhere to go, so it deselects them instead.
 */
export const tapDeselects = (wx: number, wy: number): boolean => isBlockedCell(cellOf(wx), cellOf(wy), 'staff');

/** Seconds a finger must rest before a long press opens select mode (a facing drag starts sooner). */
export const SELECT_HOLD = 0.45;

export type HoldAction = 'select' | 'face' | null;

/**
 * What a finger held still does on touch.
 * - On one of your own units: select mode (that unit joins the selection).
 * - On an enemy or a fixture (barrier, booth, ...): nothing; a tap handles those.
 * - With units on foot selected: a facing drag on open ground, nothing on solid ground.
 * - With nobody on foot selected: select mode, so a drag then draws a box.
 */
export function holdAction(o: { onOwnUnit: boolean; onOther: boolean; canMoveSelection: boolean; groundOpen: boolean }): HoldAction {
  if (o.onOwnUnit) return 'select';
  if (o.onOther) return null;
  if (o.canMoveSelection) return o.groundOpen ? 'face' : null;
  return 'select';
}
