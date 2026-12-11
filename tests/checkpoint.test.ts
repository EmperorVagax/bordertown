import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, checkProgress, queueSpot, CHECK_SPOT, INSPECTOR_SPOT, type Checkpoint } from '../src/sim/checkpoint';
import { canStand } from '../src/sim/pathfinding';
import { STOP_LINE_Y, TS, WALL_Y0, WALL_Y1 } from '../src/config';

const DT = 1 / 60;
/** Seeded randomness so runs are repeatable. */
const seeded = (s = 7) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

function setup(opts = {}) {
  const units = createUnits();
  const cp = createCheckpoint(units, opts, seeded());
  return { units, cp };
}
function run(units: Unit[], cp: Checkpoint, seconds: number, each?: (cleared: number[]) => void) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const c = updateCheckpoint(cp, units, DT);
    updateUnits(units, DT);
    each?.(c);
  }
}

describe('border checkpoint', () => {
  it('the layout is walkable: queue, check spot and inspector spot are free ground north of the wall', () => {
    for (const p of [CHECK_SPOT, INSPECTOR_SPOT, queueSpot(0), queueSpot(5)]) {
      expect(canStand(p.x, p.y, 9)).toBe(true);
      expect(p.y).toBeLessThan(WALL_Y0 * TS);
    }
    expect(queueSpot(0).y).toBeLessThan(STOP_LINE_Y * TS);  // waiting happens behind the stop line
    expect(CHECK_SPOT.y).toBeGreaterThan(STOP_LINE_Y * TS); // the check happens past it
  });

  it('adds a stationary inspector that the player does not control', () => {
    const { units, cp } = setup();
    const insp = units.find(u => u.id === cp.inspectorId)!;
    expect(insp.role).toBe('inspector');
    expect(insp.type).toBe('inspector');
    run(units, cp, 20);
    expect(Math.hypot(insp.x - INSPECTOR_SPOT.x, insp.y - INSPECTOR_SPOT.y)).toBeLessThan(4);
    expect(units.filter(u => u.role === 'player').length).toBe(createUnits().length);
  });

  it('travellers arrive from the north and wait in line behind the stop line, one checked at a time', () => {
    const { units, cp } = setup({ spawnEvery: [1, 1], checkTime: [30, 30] }); // slow check: the line builds up
    let maxChecking = 0;
    run(units, cp, 25, () => {
      const travellers = units.filter(u => u.role === 'traveller');
      maxChecking = Math.max(maxChecking, [...cp.travellers.values()].filter(t => t.stage === 'checking').length);
      for (const id of cp.line) expect(units.find(u => u.id === id)!.y).toBeLessThan(STOP_LINE_Y * TS); // nobody waiting crosses the line
      expect(travellers.length).toBeLessThanOrEqual(cp.opts.maxQueue + 1);
    });
    expect(maxChecking).toBe(1);
    expect(cp.line.length).toBeGreaterThanOrEqual(3);
    // the front of the line stands on the first spot, the next one right behind
    const [a, b] = cp.line.map(id => units.find(u => u.id === id)!);
    expect(Math.hypot(a.x - queueSpot(0).x, a.y - queueSpot(0).y)).toBeLessThan(6);
    expect(Math.hypot(b.x - queueSpot(1).x, b.y - queueSpot(1).y)).toBeLessThan(6);
    const p = checkProgress(cp)!;
    expect(p).not.toBeNull();
    expect(p.k).toBeGreaterThan(0);
    expect(p.k).toBeLessThan(1);
  });

  it('the line stops growing when every waiting spot is taken', () => {
    const { units, cp } = setup({ spawnEvery: [0.5, 0.5], checkTime: [999, 999], maxQueue: 4 });
    run(units, cp, 40);
    expect(cp.line.length).toBe(4);
    expect(units.filter(u => u.role === 'traveller').length).toBe(5); // 4 waiting + 1 at the booth
  });

  it('the check progresses to done, then the traveller walks through the gate and leaves the map', () => {
    const { units, cp } = setup({ spawnEvery: [999, 999], checkTime: [4, 4] });
    const seen: number[] = [];
    let last = -1, id = -1, crossed = false;
    run(units, cp, 60, c => {
      const p = checkProgress(cp);
      if (p) { id = p.id; expect(p.k).toBeGreaterThanOrEqual(last === -1 ? 0 : last); last = p.k; }
      seen.push(...c);
      const u = units.find(x => x.id === id);
      if (u && u.y > (WALL_Y1 + 1) * TS) crossed = true;
    });
    expect(seen).toEqual([id]);
    expect(cp.served).toBe(1);
    expect(crossed).toBe(true);
    expect(units.some(u => u.id === id)).toBe(false);   // walked off the south edge
    expect(cp.travellers.size).toBe(0);
  });

  it('keeps a steady flow: several people get through over a few minutes', () => {
    const { units, cp } = setup();
    run(units, cp, 180);
    expect(cp.served).toBeGreaterThanOrEqual(10);
    for (const u of units) expect(canStand(u.x, u.y, u.r)).toBe(true);
  });
});
