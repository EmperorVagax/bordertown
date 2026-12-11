import { describe, it, expect } from 'vitest';
import { createUnits, orderMove, updateUnits, SOLDIER_SPAWNS, type Unit } from '../src/sim/units';
import { canStand } from '../src/sim/pathfinding';
import { createCombat, orderAttack, cancelAttack, updateCombat, canAttack, aimCone, weaponPose, muzzle, hitChance, SLUNG, AIMED, type Combat, type ShotEvent } from '../src/combat/combat';
import { WEAPONS, LOADOUTS, weaponOf } from '../src/combat/weapons';
import { applyDamage, isAlive, healthFraction, rollDamage } from '../src/combat/health';
import { areHostile, factionOf } from '../src/combat/factions';
import { bloodSplat, FX } from '../src/combat/effects';
import { TYPES } from '../src/sim/templates';
import { WALL_Y0, TS } from '../src/config';

const DT = 1 / 60;
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const always = (v: number) => () => v;

function setup() {
  const units = createUnits(lcg(7));
  const combat = createCombat(units);
  const ranger = units.find(u => u.type === 'ranger')!;
  const soldier = units.find(u => u.type === 'soldier')!;
  return { units, combat, ranger, soldier };
}
/** Run combat + movement; collects every shot. */
function run(units: Unit[], c: Combat, seconds: number, rnd: () => number = Math.random, each?: () => void) {
  const shots: ShotEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) { shots.push(...updateCombat(c, units, DT, rnd)); updateUnits(units, DT); each?.(); }
  return shots;
}

describe('weapons data', () => {
  it('every weapon has sane values and rangers carry the rifle', () => {
    for (const w of Object.values(WEAPONS)) {
      expect(w.range).toBeGreaterThan(0); expect(w.aimTime).toBeGreaterThan(0); expect(w.readyTime).toBeGreaterThan(0);
      expect(w.accuracy).toBeGreaterThanOrEqual(0); expect(w.accuracy).toBeLessThanOrEqual(1);
      expect(w.damage).toBeGreaterThan(0); expect(w.coneAngle).toBeGreaterThan(0);
    }
    for (const id of Object.values(LOADOUTS)) expect(WEAPONS[id!]).toBeDefined();
    expect(weaponOf('ranger')?.id).toBe('rifle');
    expect(weaponOf('citizen')).toBeNull();
    expect(WEAPONS.rifle.accuracy).toBe(0.6);
  });
});

describe('health', () => {
  it('takes damage, clamps at zero, reports the kill once', () => {
    const h = { hp: 30, maxHp: 100 };
    expect(applyDamage(h, { amount: 18, kind: 'bullet' })).toEqual({ dealt: 18, killed: false });
    expect(applyDamage(h, { amount: 50, kind: 'bullet' })).toEqual({ dealt: 12, killed: true });
    expect(h.hp).toBe(0); expect(isAlive(h)).toBe(false); expect(healthFraction(h)).toBe(0);
    expect(applyDamage(h, { amount: 10, kind: 'bullet' })).toEqual({ dealt: 0, killed: false });
  });
  it('damage spread stays within bounds', () => {
    const r = lcg(3);
    for (let i = 0; i < 200; i++) { const d = rollDamage(18, 0.2, r); expect(d).toBeGreaterThanOrEqual(18 * 0.8); expect(d).toBeLessThanOrEqual(18 * 1.2); }
  });
});

describe('factions', () => {
  it('rangers and Union soldiers are enemies; townsfolk are nobody\'s target', () => {
    expect(factionOf('ranger')).toBe('warden'); expect(factionOf('soldier')).toBe('union'); expect(factionOf('citizen')).toBe('town');
    expect(areHostile('ranger', 'soldier')).toBe(true);
    expect(areHostile('ranger', 'citizen')).toBe(false);
    expect(areHostile('ranger', 'ranger')).toBe(false);
  });
});

describe('target soldier', () => {
  it('stands across the border on open ground and does not wander', () => {
    const { units, soldier } = setup();
    expect(units.filter(u => u.type === 'soldier').length).toBe(SOLDIER_SPAWNS.length);
    expect(soldier.y).toBeLessThan(WALL_Y0 * TS);
    expect(canStand(soldier.x, soldier.y, soldier.r)).toBe(true);
    expect(soldier.wander).toBeNull();
    expect(TYPES.soldier.controllable).toBe(false);
    const x = soldier.x, y = soldier.y;
    for (let i = 0; i < 600; i++) updateUnits(units, DT);
    expect(Math.hypot(soldier.x - x, soldier.y - y)).toBeLessThan(1);
  });
});

describe('attack orders', () => {
  it('only armed units take an attack order, and only on enemies', () => {
    const { units, combat, ranger, soldier } = setup();
    const citizen = units.find(u => u.type === 'citizen')!, jeep = units.find(u => u.type === 'jeep')!;
    expect(orderAttack(combat, [ranger, jeep, citizen], soldier)).toBe(1);
    expect(combat.arms.get(ranger.id)!.target).toBe(soldier.id);
    expect(canAttack(combat, ranger, citizen)).toBe(false);
    expect(orderAttack(combat, [ranger], citizen)).toBe(0);
  });

  it('weapon starts slung; ranger walks into range, raises, aims with a closing cone, then fires', () => {
    const { units, combat, ranger, soldier } = setup();
    const a = combat.arms.get(ranger.id)!, w = WEAPONS.rifle;
    expect(a.raise).toBe(0);
    expect(Math.hypot(soldier.x - ranger.x, soldier.y - ranger.y)).toBeGreaterThan(w.range); // has to walk first
    orderAttack(combat, [ranger], soldier);
    let maxRaiseWhileFar = 0, cones: number[] = [], firstShot: ShotEvent | null = null, inRangeAt = -1, i = 0;
    run(units, combat, 25, always(0.1), () => {
      i++;
      const d = Math.hypot(soldier.x - ranger.x, soldier.y - ranger.y);
      if (d > w.range) maxRaiseWhileFar = Math.max(maxRaiseWhileFar, a.raise);
      else if (inRangeAt < 0) inRangeAt = i;
      const c = aimCone(a);
      if (c !== null && !firstShot) cones.push(c);
    });
    // re-run cheaply to capture the first shot event
    const s2 = setup(); orderAttack(s2.combat, [s2.ranger], s2.soldier);
    firstShot = run(s2.units, s2.combat, 25, always(0.1))[0];
    expect(maxRaiseWhileFar).toBe(0);
    expect(inRangeAt).toBeGreaterThan(0);
    expect(firstShot).toBeDefined();
    expect(cones.length).toBeGreaterThan(10);
    expect(cones[0]).toBeCloseTo(w.coneAngle, 1);
    for (let k = 1; k < 20; k++) expect(cones[k]).toBeLessThanOrEqual(cones[k - 1] + 1e-9); // narrows
    expect(Math.min(...cones)).toBeLessThan(0.05);
    expect(firstShot!.hit).toBe(true);
  });

  it('a roll under 60% hits (damage, health drops), a roll over misses (no damage)', () => {
    for (const [roll, hit] of [[0.59, true], [0.61, false]] as const) {
      const { units, combat, ranger, soldier } = setup();
      orderAttack(combat, [ranger], soldier);
      let shot: ShotEvent | undefined;
      for (let i = 0; i < 30 / DT && !shot; i++) { shot = updateCombat(combat, units, DT, always(roll))[0]; updateUnits(units, DT); }
      expect(shot).toBeDefined();
      expect(shot!.hit).toBe(hit);
      if (hit) { expect(shot!.damage).toBeGreaterThan(0); expect(soldier.hp).toBe(soldier.maxHp - shot!.damage); }
      else { expect(shot!.damage).toBe(0); expect(soldier.hp).toBe(soldier.maxHp); expect(Math.hypot(shot!.to.x - soldier.x, shot!.to.y - soldier.y)).toBeGreaterThan(soldier.r); }
    }
  });

  it('hits land about 60% of the time over many shots', () => {
    const { units, combat, ranger, soldier } = setup();
    soldier.hp = soldier.maxHp = 1e9;
    orderAttack(combat, [ranger], soldier);
    const shots = run(units, combat, 400, lcg(42));
    expect(shots.length).toBeGreaterThan(100);
    const rate = shots.filter(s => s.hit).length / shots.length;
    expect(rate).toBeGreaterThan(0.5); expect(rate).toBeLessThan(0.7);
    expect(hitChance(WEAPONS.rifle, ranger, soldier, 100)).toBe(0.6);
  });

  it('keeps firing until the target dies, then slings the weapon', () => {
    const { units, combat, ranger, soldier } = setup();
    const a = combat.arms.get(ranger.id)!;
    orderAttack(combat, [ranger], soldier);
    const shots = run(units, combat, 90, lcg(5));
    expect(isAlive(soldier)).toBe(false);
    expect(shots.filter(s => s.killed).length).toBe(1);
    expect(shots[shots.length - 1].killed).toBe(true);
    expect(a.target).toBeNull();
    expect(a.raise).toBe(0);
    expect(orderAttack(combat, [ranger], soldier)).toBe(0); // can't attack the dead
  });

  it('a move order cancels the attack and the weapon is slung while walking', () => {
    const { units, combat, ranger, soldier } = setup();
    const a = combat.arms.get(ranger.id)!;
    orderAttack(combat, [ranger], soldier);
    run(units, combat, 8, always(0.99));
    expect(a.raise).toBe(1);
    cancelAttack(combat, [ranger]);
    orderMove([ranger], ranger.x - 3 * TS, ranger.y + 3 * TS);
    const hp = soldier.hp;
    const shots = run(units, combat, 3);
    expect(shots.length).toBe(0); expect(soldier.hp).toBe(hp);
    expect(a.target).toBeNull(); expect(a.raise).toBe(0);
  });

  it('several rangers attack together', () => {
    const { units, combat, soldier } = setup();
    const rangers = units.filter(u => u.type === 'ranger');
    expect(orderAttack(combat, rangers, soldier)).toBe(rangers.length);
    const shots = run(units, combat, 20, lcg(9));
    expect(new Set(shots.map(s => s.shooter)).size).toBe(rangers.length);
  });
});

describe('weapon pose', () => {
  it('goes from slung on the back to raised ahead', () => {
    expect(weaponPose(0)).toEqual(SLUNG);
    expect(weaponPose(1)).toEqual(AIMED);
    expect(SLUNG.x).toBeLessThan(0);           // behind the body centre
    const { combat, ranger } = setup();
    const a = combat.arms.get(ranger.id)!;
    ranger.heading = 0; a.raise = 1;
    const m = muzzle(ranger, a);
    expect(m.x).toBeCloseTo(ranger.x + WEAPONS.rifle.look.length, 5); // pointing forward
  });
});

describe('blood', () => {
  it('splats near the hit, thrown along the shot direction', () => {
    const b = bloodSplat({ x: 100, y: 100 }, 0, lcg(1));
    expect(b.length).toBeGreaterThanOrEqual(2 + FX.blood.drops[0]);
    for (const p of b) { expect(Math.hypot(p.x - 100, p.y - 100)).toBeLessThan(FX.blood.spray + 8); expect(p.r).toBeGreaterThan(0); }
    const drops = b.slice(2);
    expect(drops.reduce((s, p) => s + (p.x - 100), 0)).toBeGreaterThan(0);
  });
});

describe('approach', () => {
  it('walks the short way to a firing spot south of the wall instead of round through the gate', () => {
    const { units, combat, ranger, soldier } = setup();
    orderAttack(combat, [ranger], soldier);
    const x0 = ranger.x;
    let firstShotAt: { x: number; y: number } | null = null;
    for (let i = 0; i < 20 / DT && !firstShotAt; i++) {
      if (updateCombat(combat, units, DT, always(0.99)).length) firstShotAt = { x: ranger.x, y: ranger.y };
      updateUnits(units, DT);
    }
    expect(firstShotAt).not.toBeNull();
    expect(firstShotAt!.y).toBeGreaterThan((WALL_Y0 + 2) * TS);           // still on our side
    expect(Math.abs(firstShotAt!.x - x0)).toBeLessThan(3 * TS);            // no detour to the gate
    expect(Math.hypot(firstShotAt!.x - soldier.x, firstShotAt!.y - soldier.y)).toBeLessThanOrEqual(WEAPONS.rifle.range);
  });
});

describe('arms bookkeeping', () => {
  it('armed units that appear later get arms; units that leave lose them', () => {
    const { units, combat, ranger } = setup();
    const extra = { ...ranger, id: 999 };
    units.push(extra);
    updateCombat(combat, units, DT);
    expect(combat.arms.has(999)).toBe(true);
    units.splice(units.indexOf(extra), 1);
    updateCombat(combat, units, DT);
    expect(combat.arms.has(999)).toBe(false);
  });
});
