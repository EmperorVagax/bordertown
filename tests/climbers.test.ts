import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, travellerById } from '../src/sim/checkpoint';
import { createClimbers, startClimb, updateClimbers, climbPose, pickColumn, CLIMB_COLUMNS, WALL_TOP, FOOT_Y, LAND_Y } from '../src/sim/climbers';
import { CLIMB_EVENTS } from '../src/sim/climbEvents';
import { createEconomy } from '../src/economy/economy';
import { createTraffic } from '../src/sim/traffic';
import { DEBUG_ACTIONS } from '../src/debug/actions';
import { factionOf, unitFaction } from '../src/combat/factions';
import { GATE_X0, GATE_X1, FOOT_X, STAFF_X, BOOTH_X } from '../src/config';

const DT = 1 / 60;
const lcg = (s: number) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

function setup() {
  const units = createUnits(lcg(3)).filter(u => u.role !== 'citizen');
  const cp = createCheckpoint(units, { spawnEvery: [9999, 9999] }, lcg(7));
  cp.spawnT = 1e9;
  return { units, cp, cl: createClimbers() };
}
function run(units: Unit[], cp: ReturnType<typeof setup>['cp'], cl: ReturnType<typeof setup>['cl'], secs: number, until?: () => boolean) {
  for (let i = 0; i < secs / DT && !(until && until()); i++) { updateCheckpoint(cp, units, DT); updateClimbers(cl, cp, units, DT); updateUnits(units, DT); }
}

describe('climb events data', () => {
  it('ladder brings four, rope one; wall columns keep clear of the checkpoint', () => {
    expect(CLIMB_EVENTS.ladder.people).toBe(4);
    expect(CLIMB_EVENTS.rope.people).toBe(1);
    for (const [a, b] of CLIMB_COLUMNS) for (const x of [a, b])
      for (const bad of [GATE_X0, GATE_X1, FOOT_X, STAFF_X, BOOTH_X]) expect(Math.abs(x - bad)).toBeGreaterThan(2);
    const col = pickColumn(lcg(1))!;
    expect(CLIMB_COLUMNS.some(([a, b]) => col >= a && col <= b)).toBe(true);
  });
  it('climbPose goes up the north face, over the top, and lands south of the wall', () => {
    const ev = CLIMB_EVENTS.ladder;
    expect(climbPose(ev, 100, 0)).toEqual({ x: 100, y: FOOT_Y, lift: 0 });
    const top = climbPose(ev, 100, ev.upFrac);
    expect(top.lift).toBe(ev.lift);
    expect(top.y).toBeGreaterThan(WALL_TOP);
    expect(climbPose(ev, 100, 1)).toEqual({ x: 100, y: LAND_Y, lift: 0 });
  });
});

describe('ladder event', () => {
  it('four sprint to the wall, place the ladder, go over one by one and run as fugitives', () => {
    const { units, cp, cl } = setup();
    const g = startClimb(cl, cp, units, 'ladder', lcg(5))!;
    expect(g.members).toHaveLength(4);
    const ids = g.members.map(m => m.id);
    expect(ids.every(id => travellerById(cp, id)!.stage === 'climbing')).toBe(true);
    expect(g.placed).toBe(false);
    run(units, cp, cl, 60, () => g.placed);
    expect(g.placed).toBe(true);
    let sawLift = false;
    run(units, cp, cl, 60, () => { sawLift ||= units.some(u => (u.lift ?? 0) > 5); return g.members.every(m => m.phase === 'landed'); });
    expect(sawLift).toBe(true);
    for (const id of ids) {
      const u = units.find(x => x.id === id)!, tr = travellerById(cp, id)!;
      expect(tr.stage).toBe('fleeing');
      expect(unitFaction(u)).toBe('fugitive');
      expect(u.scripted).toBe(false);
      expect(u.y).toBeGreaterThan(WALL_TOP);
    }
    run(units, cp, cl, 90, () => ids.every(id => travellerById(cp, id)!.stage === 'gone'));
    expect(ids.every(id => travellerById(cp, id)!.outcome === 'escaped')).toBe(true);
  });
});

describe('rope event', () => {
  it('a single climber throws the rope and goes over', () => {
    const { units, cp, cl } = setup();
    const g = startClimb(cl, cp, units, 'rope', lcg(9))!;
    expect(g.members).toHaveLength(1);
    run(units, cp, cl, 60, () => g.members[0].phase === 'landed');
    expect(g.placed).toBe(true);
    expect(travellerById(cp, g.members[0].id)!.stage).toBe('fleeing');
    expect(factionOf('ranger')).toBe('warden');
  });
  it('the debug menu starts both events', () => {
    const { units, cp, cl } = setup();
    const ctx = { economy: createEconomy(), checkpoint: cp, traffic: createTraffic(units), units, climbers: cl };
    DEBUG_ACTIONS.find(a => a.id === 'climb:ladder')!.run(ctx);
    expect(cl.groups).toHaveLength(1);
    run(units, cp, cl, 3);
    DEBUG_ACTIONS.find(a => a.id === 'climb:rope')!.run(ctx);
    expect(cl.groups).toHaveLength(2);
  });
});
