import { describe, it, expect } from 'vitest';
import { tapDeselects, holdAction, SELECT_HOLD } from '../src/input/tapRules';
const FACING_HOLD = 0.35; // FACING.holdTime in controls.ts (which needs Phaser)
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

describe('holding a finger down', () => {
  const hold = (o: Partial<Parameters<typeof holdAction>[0]>) =>
    holdAction({ onOwnUnit: false, onOther: false, canMoveSelection: false, groundOpen: true, ...o });
  it('opens select mode on your own unit, whatever is selected', () => {
    expect(hold({ onOwnUnit: true })).toBe('select');
    expect(hold({ onOwnUnit: true, canMoveSelection: true })).toBe('select');
  });
  it('opens select mode on the ground when nobody on foot is selected', () => {
    expect(hold({})).toBe('select');
    expect(hold({ groundOpen: false })).toBe('select');
  });
  it('with units selected, open ground is still a facing drag', () => {
    expect(hold({ canMoveSelection: true })).toBe('face');
    expect(hold({ canMoveSelection: true, groundOpen: false })).toBe(null);
  });
  it('does nothing on an enemy or a fixture', () => {
    expect(hold({ onOther: true })).toBe(null);
    expect(hold({ onOther: true, canMoveSelection: true })).toBe(null);
  });
  it('select mode needs a longer hold than facing', () => {
    expect(SELECT_HOLD).toBeGreaterThan(FACING_HOLD);
  });
});
