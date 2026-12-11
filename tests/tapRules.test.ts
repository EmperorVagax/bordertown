import { describe, it, expect } from 'vitest';
import { tapDeselects } from '../src/input/tapRules';
import { world } from '../src/world/map';
import { TS, WALL_Y0, STAFF_X, FOOT_X } from '../src/config';

const at = (cx: number, cy: number): [number, number] => [cx * TS + TS / 2, cy * TS + TS / 2];

describe('tapping with your units selected', () => {
  it('a building, the wall or a tree deselects them', () => {
    const hq = world.buildings.find(b => b.label === 'Ranger HQ')!;
    expect(tapDeselects(...at(hq.x + 1, hq.y + 1))).toBe(true);
    expect(tapDeselects(...at(2, WALL_Y0))).toBe(true);
    const tree = world.trees[0];
    expect(tapDeselects(...at(tree.x, tree.y))).toBe(true);
  });
  it('open ground, roads, paths and the staff gate are move orders', () => {
    expect(tapDeselects(...at(20, 21))).toBe(false);
    expect(tapDeselects(...at(32, 24))).toBe(false);
    expect(tapDeselects(...at(FOOT_X, WALL_Y0))).toBe(false);
    expect(tapDeselects(...at(STAFF_X, WALL_Y0))).toBe(false);
  });
});
