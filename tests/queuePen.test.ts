import { describe, it, expect } from 'vitest';
import { penSlots, penFenceCells, penEntrance, penBounds, type PenDef } from '../src/sim/queuePen';
import { PEN } from '../src/config';
import { isBlockedCell, cellOf } from '../src/world/map';
import { canStand, findPath } from '../src/sim/pathfinding';
import { PEN_SLOTS, DEFAULT_OPTIONS } from '../src/sim/checkpoint';

const small: PenDef = { frontRow: 10, eastX: 6, westX: 2, lanes: 3, spacing: 16, tile: 32 };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('queue pen slot generation', () => {
  it('starts at the east end of the front lane and zig-zags north, lane by lane', () => {
    const s = penSlots(small);
    expect(s[0]).toEqual({ x: 6 * 32 + 16, y: 10 * 32 + 16 });
    const rows = [...new Set(s.map(p => Math.floor(p.y / 32)))];
    expect(rows[0]).toBe(10);
    expect(rows.includes(8) && rows.includes(6)).toBe(true);
    // lane 0 runs west, lane 1 runs east
    const lane0 = s.filter(p => Math.floor(p.y / 32) === 10), lane1 = s.filter(p => Math.floor(p.y / 32) === 8);
    expect(lane0[lane0.length - 1].x).toBeLessThan(lane0[0].x);
    expect(lane1[lane1.length - 1].x).toBeGreaterThan(lane1[0].x);
  });

  it('spaces people evenly along the path (never closer than the spacing, never further apart)', () => {
    const s = penSlots(small);
    for (let i = 1; i < s.length; i++) {
      expect(dist(s[i - 1], s[i])).toBeLessThanOrEqual(small.spacing + 1e-6);
      expect(dist(s[i - 1], s[i])).toBeGreaterThan(small.spacing * 0.5); // corners shorten the straight-line gap a little
    }
  });

  it('more lanes or tighter spacing give more slots', () => {
    expect(penSlots({ ...small, lanes: 4 }).length).toBeGreaterThan(penSlots(small).length);
    expect(penSlots({ ...small, spacing: 8 }).length).toBeGreaterThan(penSlots(small).length);
    expect(penSlots({ ...small, lanes: 1 })[0]).toEqual(penSlots(small)[0]);
  });

  it('fences separate the lanes but leave a gap at each turn and one entrance', () => {
    const f = new Set(penFenceCells(small).map(([x, y]) => x + ',' + y));
    expect(f.has('3,9')).toBe(true);   // between lane 0 and 1
    expect(f.has('2,9')).toBe(false);  // the gap at the west turn
    expect(f.has('2,7')).toBe(true);
    expect(f.has('5,7')).toBe(false);  // the gap at the east turn
    const e = penEntrance(small);
    expect(f.has(Math.floor(e.x / 32) + ',' + Math.floor(e.y / 32))).toBe(false);
    // no fence on a slot
    for (const p of penSlots(small)) expect(f.has(Math.floor(p.x / 32) + ',' + Math.floor(p.y / 32))).toBe(false);
  });

  it('the bounds cover every fence and slot', () => {
    const b = penBounds(small);
    for (const [x, y] of penFenceCells(small)) { expect(x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1).toBe(true); }
    for (const p of penSlots(small)) { const x = Math.floor(p.x / 32), y = Math.floor(p.y / 32); expect(x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1).toBe(true); }
  });
});

describe('the real checkpoint pen', () => {
  it('holds the whole line, and every slot is free ground', () => {
    expect(PEN_SLOTS.length).toBeGreaterThanOrEqual(DEFAULT_OPTIONS.maxQueue);
    expect(DEFAULT_OPTIONS.maxQueue).toBeGreaterThanOrEqual(20);
    for (const p of PEN_SLOTS) { expect(isBlockedCell(cellOf(p.x), cellOf(p.y))).toBe(false); expect(canStand(p.x, p.y, 9)).toBe(true); }
  });

  it('fences are solid, and a newcomer can only reach the lanes through the entrance, then along the zig-zag', () => {
    for (const [x, y] of penFenceCells(PEN)) expect(isBlockedCell(x, y)).toBe(true);
    const last = PEN_SLOTS[DEFAULT_OPTIONS.maxQueue - 1], front = PEN_SLOTS[0], e = penEntrance(PEN);
    const path = findPath(e.x, e.y - 40, 9, last.x, last.y)!;
    expect(path).not.toBeNull();
    // walking from the north edge to the front of the line is far longer than a straight walk: it follows the lanes
    const to = findPath(e.x, e.y - 40, 9, front.x, front.y)!;
    const len = [{ x: e.x, y: e.y - 40 }, ...to].reduce((a, p, i, arr) => i ? a + dist(arr[i - 1], p) : 0, 0);
    expect(len).toBeGreaterThan(dist(e, front) * 1.3);
  });
});
