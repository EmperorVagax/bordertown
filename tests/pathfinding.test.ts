import { describe, it, expect } from 'vitest';
import { astar, findPath, canStand, freeCellsNear } from '../src/sim/pathfinding';
import { createUnits, orderMove, updateUnits } from '../src/sim/units';
import { cellCenter, isBlockedCell } from '../src/world/map';
import { GATE_X0, GATE_X1, WALL_Y0, WALL_Y1 } from '../src/config';

describe('pathfinding', () => {
  it('returns null for a blocked goal', () => {
    expect(astar(24, 24, 22, 27)).toBeNull(); // inside Ranger HQ
  });
  it('routes through the border gate only', () => {
    const cells = astar(24, 24, 20, 8)!;
    expect(cells).not.toBeNull();
    for (const [cx, cy] of cells) {
      if (cy >= WALL_Y0 && cy <= WALL_Y1) expect(cx >= GATE_X0 && cx <= GATE_X1).toBe(true);
    }
  });
  it('smoothed path stays standable for a jeep', () => {
    const p = findPath(cellCenter(38), cellCenter(24), 14, cellCenter(10), cellCenter(5))!;
    expect(p.length).toBeGreaterThan(0);
    for (const q of p) expect(canStand(q.x, q.y, 14)).toBe(true);
  });
  it('freeCellsNear returns distinct free cells', () => {
    const cs = freeCellsNear(cellCenter(24), cellCenter(27), 8);
    expect(new Set(cs.map(c => c.join(','))).size).toBe(8);
    for (const [x, y] of cs) expect(isBlockedCell(x, y)).toBe(false);
  });
});

describe('units', () => {
  it('a group ordered across the border arrives and never overlaps walls', () => {
    const units = createUnits();
    orderMove(units, cellCenter(20), cellCenter(6));
    for (let i = 0; i < 60 * 40; i++) updateUnits(units, 1 / 60);
    for (const u of units) {
      expect(canStand(u.x, u.y, u.r)).toBe(true);
      expect(u.y).toBeLessThan(WALL_Y0 * 32);
    }
  });
});
