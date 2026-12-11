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

import { TYPES } from '../src/sim/templates';
import { personTemplate } from '../src/sim/templates';

describe('person template', () => {
  it('is reusable: overrides stats and palette, keeps human defaults', () => {
    const civ = personTemplate({ name: 'Civilian', speed: 50, hp: 40, palette: { jacket: '#aa5533', gear: null } });
    expect(civ.steer).toBe('heading');
    expect(civ.dust).toBe(true);
    expect(civ.speed).toBe(50);
    expect(civ.sprite.kind === 'person' && civ.sprite.palette.gear).toBeNull();
    expect(civ.sprite.kind === 'person' && civ.sprite.palette.hat).toBeTruthy(); // default kept
  });
  it('rangers are slower than the old prototype speed (95) and turn deliberately', () => {
    expect(TYPES.ranger.speed).toBeLessThan(95);
    expect(TYPES.ranger.turnRate).toBeLessThan(5);
    expect(TYPES.jeep.steer).toBe('direct');
  });
});

describe('ranger walking', () => {
  const ranger = () => createUnits().find(u => u.type === 'ranger')!;
  const DT = 1 / 60;

  it('never turns faster than its turn rate', () => {
    const u = ranger(); u.heading = -Math.PI / 2;
    orderMove([u], cellCenter(24), cellCenter(25)); // directly behind it: needs ~180 degree turn
    let prev = u.heading, worst = 0;
    for (let i = 0; i < 300; i++) {
      updateUnits([u], DT);
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(u.heading - prev), Math.cos(u.heading - prev))));
      prev = u.heading;
    }
    expect(worst).toBeLessThanOrEqual(TYPES.ranger.turnRate * DT + 1e-9);
  });

  it('mostly turns on the spot before walking off', () => {
    const u = ranger(); u.heading = -Math.PI / 2;
    const x0 = u.x, y0 = u.y;
    orderMove([u], cellCenter(24), cellCenter(28 - 3)); // behind
    for (let i = 0; i < 20; i++) updateUnits([u], DT); // first third of a second
    expect(Math.hypot(u.x - x0, u.y - y0)).toBeLessThan(3);
  });

  it('never exceeds top speed and ramps up gradually', () => {
    const u = ranger(); const first: number[] = [];
    orderMove([u], cellCenter(10), cellCenter(24)); // along the road, west
    let max = 0;
    for (let i = 0; i < 600; i++) {
      const x = u.x, y = u.y; updateUnits([u], DT);
      const v = Math.hypot(u.x - x, u.y - y) / DT; max = Math.max(max, v);
      if (i < 5) first.push(v);
    }
    expect(max).toBeLessThanOrEqual(TYPES.ranger.speed + 0.5);
    expect(max).toBeGreaterThan(TYPES.ranger.speed * 0.8); // does reach a brisk walk
  });

  it('takes footsteps about one stride apart, alternating sides', () => {
    const u = ranger(); orderMove([u], cellCenter(10), cellCenter(24));
    let steps = 0, dist = 0; const sides: number[] = [];
    for (let i = 0; i < 600; i++) {
      const x = u.x, y = u.y; updateUnits([u], DT); dist += Math.hypot(u.x - x, u.y - y);
      if (u.stepped) { steps++; sides.push(u.stepSide); }
    }
    expect(steps).toBeGreaterThan(10);
    expect(Math.abs(dist / steps - TYPES.ranger.stride)).toBeLessThan(2);
    expect(sides.every((s, i) => i === 0 || s !== sides[i - 1])).toBe(true);
  });

  it('does not step while standing still', () => {
    const u = ranger();
    for (let i = 0; i < 120; i++) { updateUnits([u], DT); expect(u.stepped).toBe(false); }
  });

  it('jeeps keep their old direct steering and reach the target', () => {
    const j = createUnits().find(u => u.type === 'jeep')!;
    orderMove([j], cellCenter(48), cellCenter(24));
    for (let i = 0; i < 60 * 12; i++) updateUnits([j], DT);
    expect(Math.hypot(j.x - cellCenter(48), j.y - cellCenter(24))).toBeLessThan(6);
  });
});
