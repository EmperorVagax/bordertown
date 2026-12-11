import { describe, it, expect } from 'vitest';
import { makeUnit, orderMove, type Unit } from '../src/sim/units';
import { createCombat, orderAttack, setReady } from '../src/combat/combat';
import { cellCenter } from '../src/world/map';
import { createIdle, updateIdle, idleRun, idleTurn, isCalm, pickAnim, SETTLE, GAP, FIRST_GAP, type Idle } from '../src/idle/idle';
import { IDLE_ANIMS, IDLE_TYPES, smokePose, keyframes, type IdleAnimDef } from '../src/idle/anims';

const DT = 1 / 30;
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const at = (id: number, type: Unit['type'], cx: number, cy: number, role: Unit['role'] = 'player') =>
  makeUnit(id, type, cellCenter(cx), cellCenter(cy), role);
const tick = (idle: Idle, units: Unit[], s: number, combat = createCombat(units), rnd = lcg(7)) => {
  for (let i = 0; i < Math.round(s / DT); i++) updateIdle(idle, units, combat, DT, rnd);
};
/** Run until the unit starts an animation; returns the seconds it took (Infinity if it never did). */
const untilStart = (idle: Idle, units: Unit[], id: number, max = 400, combat = createCombat(units), rnd = lcg(3)) => {
  for (let t = 0; t < max; t += DT) { updateIdle(idle, units, combat, DT, rnd); if (idleRun(idle, id)) return t; }
  return Infinity;
};

describe('idle animation list', () => {
  it('has a smoke and a look around, each well formed', () => {
    const ids = IDLE_ANIMS.map(d => d.id);
    expect(ids).toContain('smoke');
    expect(ids).toContain('lookAround');
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of IDLE_ANIMS) {
      expect(d.weight).toBeGreaterThan(0);
      expect(d.duration[0]).toBeGreaterThan(0);
      expect(d.duration[1]).toBeGreaterThanOrEqual(d.duration[0]);
      expect(d.turn || d.smoke).toBeTruthy();
    }
  });

  it('rangers, guards and soldiers idle; townsfolk and vehicles do not', () => {
    expect(IDLE_TYPES).toEqual(expect.arrayContaining(['ranger', 'guard', 'soldier']));
    expect(IDLE_TYPES).not.toContain('citizen');
    expect(IDLE_TYPES).not.toContain('jeep');
  });

  it('look-arounds start and end facing front, and turn only a sane amount', () => {
    for (const d of IDLE_ANIMS.filter(x => x.turn)) for (const seed of [0.1, 0.9]) {
      expect(d.turn!(0, 5, seed)).toBeCloseTo(0);
      expect(d.turn!(5, 5, seed)).toBeCloseTo(0);
      let maxA = 0;
      for (let t = 0; t <= 5; t += 0.05) maxA = Math.max(maxA, Math.abs(d.turn!(t, 5, seed)));
      expect(maxA).toBeGreaterThan(0.5);
      expect(maxA).toBeLessThan(1.6);
    }
  });

  it('keyframes ease between keys and hold at the ends', () => {
    const k: [number, number][] = [[0, 0], [0.5, 1], [1, 0]];
    expect(keyframes(k, -1)).toBe(0);
    expect(keyframes(k, 0.5)).toBe(1);
    expect(keyframes(k, 0.25)).toBeCloseTo(0.5);
    expect(keyframes(k, 2)).toBe(0);
  });

  it('smoking: the hand goes to the mouth, the tip flares on the drag, smoke is breathed out after', () => {
    const dur = 14;
    let up = false, flare = 0, exhaled = false;
    for (let t = 0; t < dur; t += 0.05) {
      const p = smokePose(t, dur);
      if (p.hand > 0.99) { up = true; flare = Math.max(flare, p.glow); }
      if (p.exhale > 0) { exhaled = true; expect(p.hand).toBeLessThan(1.01); }
    }
    expect(up).toBe(true);
    expect(flare).toBeGreaterThan(0.9);
    expect(exhaled).toBe(true);
    expect(smokePose(0, dur).alpha).toBe(0);             // lit up...
    expect(smokePose(dur, dur).alpha).toBe(0);           // ...and flicked away
    expect(smokePose(dur - 0.3, dur).hand).toBe(0);
  });
});

describe('when idle animations play', () => {
  it('a unit standing calm eventually plays one, but not before it has settled and waited', () => {
    const u = at(1, 'guard', 25, 21);
    const idle = createIdle();
    const t = untilStart(idle, [u], 1);
    expect(t).toBeLessThan(FIRST_GAP[1] + SETTLE + 1);
    expect(t).toBeGreaterThanOrEqual(Math.min(FIRST_GAP[0], SETTLE) - DT);
  });

  it('they are rare: a long gap after each one', () => {
    const u = at(1, 'ranger', 25, 24);
    const idle = createIdle(), combat = createCombat([u]), rnd = lcg(11);
    let starts = 0, was = false;
    const seconds = 600;
    for (let i = 0; i < seconds / DT; i++) {
      updateIdle(idle, [u], combat, DT, rnd);
      const now = !!idleRun(idle, 1);
      if (now && !was) starts++;
      was = now;
    }
    expect(starts).toBeGreaterThan(0);
    expect(starts).toBeLessThanOrEqual(Math.ceil(seconds / GAP[0]));
  });

  it('timing is random per unit, so a squad does not move in step', () => {
    const units = [1, 2, 3, 4].map(i => at(i, 'ranger', 24 + i, 24));
    const idle = createIdle(), combat = createCombat(units), rnd = lcg(5);
    const first = new Map<number, number>();
    for (let t = 0; t < 300 && first.size < 4; t += DT) {
      updateIdle(idle, units, combat, DT, rnd);
      for (const u of units) if (!first.has(u.id) && idleRun(idle, u.id)) first.set(u.id, t);
    }
    expect(new Set([...first.values()].map(t => Math.round(t))).size).toBeGreaterThan(1);
  });

  it('townsfolk never idle-animate', () => {
    const c = at(1, 'citizen', 25, 30, 'citizen');
    c.wander = null;
    const idle = createIdle();
    expect(untilStart(idle, [c], 1, 300)).toBe(Infinity);
    expect(isCalm(c)).toBe(false);
  });

  it('a move order cancels it at once, and the look turn snaps back to 0', () => {
    const u = at(1, 'guard', 25, 21);
    const idle = createIdle(), combat = createCombat([u]);
    // force a look-around so the turn is non-zero
    const look = IDLE_ANIMS.find(d => d.id === 'lookAround')!;
    idle.units.set(1, { wait: 0, calm: SETTLE, harm: 0, run: { def: look, t: 1.2, dur: 5, seed: 0.2 } });
    expect(Math.abs(idleTurn(idle, 1))).toBeGreaterThan(0.3);
    orderMove([u], cellCenter(30), cellCenter(26));
    updateIdle(idle, [u], combat, DT);
    expect(idleRun(idle, 1)).toBeNull();
    expect(idleTurn(idle, 1)).toBe(0);
  });

  it('combat cancels it: attacking, raising the weapon, or being hit', () => {
    const smoke = IDLE_ANIMS.find(d => d.id === 'smoke')!;
    const run = () => ({ def: smoke, t: 2, dur: 12, seed: 0.5 });
    const setup = () => {
      const g = at(1, 'guard', 25, 21), s = at(2, 'soldier', 24, 12, 'enemy');
      const units = [g, s], combat = createCombat(units), idle = createIdle();
      updateIdle(idle, units, combat, DT);
      idle.units.get(1)!.run = run();
      return { g, s, units, combat, idle };
    };
    { // attack order
      const { g, s, units, combat, idle } = setup();
      orderAttack(combat, [g], s);
      updateIdle(idle, units, combat, DT);
      expect(idleRun(idle, 1)).toBeNull();
    }
    { // weapon up
      const { g, units, combat, idle } = setup();
      setReady(combat, [g], true);
      updateIdle(idle, units, combat, DT);
      expect(idleRun(idle, 1)).toBeNull();
    }
    { // shot
      const { g, units, combat, idle } = setup();
      g.hp -= 10;
      updateIdle(idle, units, combat, DT);
      expect(idleRun(idle, 1)).toBeNull();
    }
    { // soldier hit with a baton (non-lethal: hp unchanged)
      const { s, units, combat, idle } = setup();
      idle.units.get(2)!.run = run();
      combat.resist.set(2, { value: 10, max: 100 });
      updateIdle(idle, units, combat, DT);
      expect(idleRun(idle, 2)).toBeNull();
      expect(s.hp).toBe(s.maxHp);
    }
  });

  it('the dead and the knocked-down do not idle', () => {
    const u = at(1, 'ranger', 25, 24);
    u.hp = 0;
    expect(isCalm(u)).toBe(false);
    const v = at(2, 'ranger', 26, 24);
    v.down = true;
    expect(isCalm(v)).toBe(false);
  });

  it('after a cancel it must settle again before the next one', () => {
    const u = at(1, 'ranger', 25, 24);
    const idle = createIdle(), combat = createCombat([u]);
    updateIdle(idle, [u], combat, DT);
    const s = idle.units.get(1)!;
    s.wait = 0; s.calm = SETTLE + 1;
    u.speedNow = 30;                       // walking
    updateIdle(idle, [u], combat, DT);
    u.speedNow = 0;
    tick(idle, [u], SETTLE - 0.5, combat);
    expect(idleRun(idle, 1)).toBeNull();
    tick(idle, [u], 1, combat);
    expect(idleRun(idle, 1)).not.toBeNull();
  });

  it('picks by weight and honours per-type lists, so new animations just slot in', () => {
    const only: IdleAnimDef = { id: 'stretch', weight: 1, duration: [2, 3], types: ['guard'], turn: () => 0 };
    const list = [...IDLE_ANIMS, only];
    const ranger = at(1, 'ranger', 25, 24), guard = at(2, 'guard', 25, 21);
    const rnd = lcg(9);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      expect(pickAnim(ranger, rnd, list)!.id).not.toBe('stretch');
      seen.add(pickAnim(guard, rnd, list)!.id);
    }
    expect(seen).toEqual(new Set(list.map(d => d.id)));
  });

  it('forgets units that left', () => {
    const u = at(1, 'ranger', 25, 24);
    const idle = createIdle();
    tick(idle, [u], 0.1);
    expect(idle.units.has(1)).toBe(true);
    tick(idle, [], 0.1);
    expect(idle.units.has(1)).toBe(false);
  });
});
