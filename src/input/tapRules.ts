import { isBlockedCell, cellOf } from '../world/map';

/**
 * With your units selected, a tap on open ground is a move order. A tap on solid ground nobody can
 * stand on (a building, the wall, a tree or rock) is nowhere to go, so it deselects them instead.
 */
export const tapDeselects = (wx: number, wy: number): boolean => isBlockedCell(cellOf(wx), cellOf(wy), 'staff');
