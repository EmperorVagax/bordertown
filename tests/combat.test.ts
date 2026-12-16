import { describe, it, expect } from 'vitest';
/** The game starts without jeeps: these tests park two on the town road, where they used to start. */
const PARKED: [number, number][] = [[38, 24], [40, 24]];
import { createUnits, orderMove, updateUnits, SOLDIER_SPAWNS, type Unit } from '../src/sim/units';
import { canStand } from '../src/sim/pathfinding';
import { createCombat, orderAttack, cancelAttack, updateCombat, canAttack, aimCone, weaponPose, muzzle, hitChance, SLUNG, AIMED, type Combat, type ShotEvent } from '../src/combat/combat';
import { WEAPONS, LOADOUTS, weaponOf } from '../src/combat/weapons';
import { applyDamage, isAlive, healthFraction, rollDamage } from '../src/combat/health';
import { areHostile, factionOf } from '../src/combat/factions';
import { bloodSplat, FX } from '../src/combat/effects';
import * as effects from '../src/combat/effects';
import { TYPES } from '../src/sim/templates';
import { WALL_Y0, TS } from '../src/config';

const DT = 1 / 60;
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const always = (v: number) => () => v;

/**
 * A fresh world. Most tests here are about the rifle and orders, so armed units are switched to the
 * old defaults (lethal, defensive); pass `defaults` to keep the game's own (non-lethal, aggressive).
 */
function setup(defaults = false) {
  const units = createUnits(lcg(7), 4, PARKED); // a squad of rangers, as before hiring
  const combat = createCombat(units);
  if (!defaults) {
    const armed = units.filter(u => combat.arms.has(u.id));
    setForce(combat, armed, 'lethal'); setStance(combat, armed, 'defensive');
  }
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
      expect(w.damage + w.subdual).toBeGreaterThan(0);
      if (w.kind === 'ranged') expect(w.coneAngle).toBeGreaterThan(0);
    }
    for (const l of Object.values(LOADOUTS)) { expect(WEAPONS[l!.lethal]).toBeDefined(); expect(WEAPONS[l!.nonLethal]).toBeDefined(); }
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
  it('rangers and Aldermoor soldiers are enemies; townsfolk are nobody\'s target', () => {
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

  it('a roll under the hit chance hits (damage, health drops), a roll over misses (no damage)', () => {
    for (const [roll, hit] of [[0.01, true], [0.99, false]] as const) {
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

  it('hits land as often as the hit chance at that distance says, over many shots', () => {
    const { units, combat, ranger, soldier } = setup();
    soldier.hp = soldier.maxHp = 1e9;
    orderAttack(combat, [ranger], soldier);
    const shots = run(units, combat, 400, lcg(42));
    expect(shots.length).toBeGreaterThan(100);
    const rate = shots.filter(s => s.hit).length / shots.length;
    const want = hitChance(WEAPONS.rifle, ranger, soldier, Math.hypot(ranger.x - soldier.x, ranger.y - soldier.y));
    expect(Math.abs(rate - want)).toBeLessThan(0.08);
    expect(hitChance(WEAPONS.rifle, ranger, soldier, WEAPONS.rifle.range / 2)).toBeCloseTo(0.6); // the weapon's accuracy at half range
  });

  it('guns hit more often the closer they are; batons do not care', () => {
    const { ranger, soldier } = setup();
    const r = WEAPONS.rifle, at = (d: number) => hitChance(r, ranger, soldier, d);
    expect(at(20)).toBeGreaterThan(at(r.range * 0.3));
    expect(at(r.range * 0.3)).toBeGreaterThan(at(r.range * 0.7));
    expect(at(r.range * 0.7)).toBeGreaterThan(at(r.range));
    for (let d = 0; d <= r.range * 1.2; d += 7) { expect(at(d)).toBeLessThanOrEqual(1); expect(at(d)).toBeGreaterThanOrEqual(0); }
    expect(at(r.range * 2)).toBeCloseTo(at(r.range));               // flat past the end
    expect(hitChance(WEAPONS.baton, ranger, soldier, 2)).toBe(hitChance(WEAPONS.baton, ranger, soldier, 9));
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

import { blockerBetween, hasLineOfFire, segmentHitsCircle, segmentHitsRect, COVER } from '../src/combat/lineOfFire';
import { setReady, readyState, BLOCKED_GRACE } from '../src/combat/combat';
import { deadBarAlpha } from '../src/combat/effects';
import { cellCenter, world } from '../src/world/map';

const at = (u: Unit, cx: number, cy: number) => { u.x = cellCenter(cx); u.y = cellCenter(cy); u.path = []; };

describe('line of fire', () => {
  it('geometry helpers', () => {
    expect(segmentHitsCircle({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 5 }, 8)).toBe(true);
    expect(segmentHitsCircle({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 20 }, 8)).toBe(false);
    expect(segmentHitsCircle({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 130, y: 0 }, 8)).toBe(false); // beyond the end
    const r = { x0: 40, y0: -10, x1: 60, y1: 10 };
    expect(segmentHitsRect({ x: 0, y: 0 }, { x: 100, y: 0 }, r)).toBe(true);
    expect(segmentHitsRect({ x: 0, y: 30 }, { x: 100, y: 30 }, r)).toBe(false);
    expect(segmentHitsRect({ x: 0, y: 0 }, { x: 30, y: 0 }, r)).toBe(false);
  });

  it('rocks, trees and buildings block; the low border wall does not', () => {
    const rock = world.trees.find(t => t.rock && t.x === 23 && t.y === 11)!;
    expect(rock).toBeDefined();
    expect(blockerBetween({ x: cellCenter(23), y: cellCenter(10) }, { x: cellCenter(23), y: cellCenter(19) })?.kind).toBe('rock');
    const tree = world.trees.find(t => !t.rock)!;
    expect(blockerBetween({ x: cellCenter(tree.x) - 60, y: cellCenter(tree.y) }, { x: cellCenter(tree.x) + 60, y: cellCenter(tree.y) })?.kind).toBe('tree');
    const hq = world.buildings.find(b => b.label === 'Ranger HQ')!;
    expect(blockerBetween({ x: hq.x * 32 - 20, y: (hq.y + 1) * 32 }, { x: (hq.x + hq.w) * 32 + 20, y: (hq.y + 1) * 32 })?.kind).toBe('building');
    // straight over the wall, in open ground on both sides
    expect(hasLineOfFire({ x: cellCenter(24), y: cellCenter(12) }, { x: cellCenter(24), y: cellCenter(21) })).toBe(true);
  });

  it('vehicles block, unless ignored or switched off in COVER', () => {
    const { units } = setup();
    const jeep = units.find(u => u.type === 'jeep')!;
    at(jeep, 24, 19);
    const a = { x: cellCenter(24), y: cellCenter(12) }, b = { x: cellCenter(24), y: cellCenter(22) };
    expect(blockerBetween(a, b, units)?.kind).toBe('vehicle');
    expect(hasLineOfFire(a, b, units, [jeep.id])).toBe(true);
    COVER.vehicle = false;
    try { expect(hasLineOfFire(a, b, units)).toBe(true); } finally { COVER.vehicle = true; }
  });
});

describe('shooting around cover', () => {
  it('a ranger behind a boulder does not fire through it; he moves to a clear spot, then shoots', () => {
    const { units, combat, ranger, soldier } = setup();
    at(soldier, 23, 10); at(ranger, 23, 19);
    expect(hasLineOfFire(ranger, soldier, units)).toBe(false);
    orderAttack(combat, [ranger], soldier);
    const x0 = ranger.x;
    let shot: ShotEvent | undefined;
    for (let i = 0; i < 20 / DT && !shot; i++) { shot = updateCombat(combat, units, DT, always(0.99))[0]; updateUnits(units, DT); }
    expect(shot).toBeDefined();
    expect(Math.abs(ranger.x - x0)).toBeGreaterThan(10);         // stepped aside
    expect(hasLineOfFire(ranger, soldier, units, [ranger.id, soldier.id])).toBe(true);
    expect(Math.hypot(ranger.x - soldier.x, ranger.y - soldier.y)).toBeLessThanOrEqual(WEAPONS.rifle.range);
  });

  it('a jeep in the way stops the shot; after a short wait the ranger repositions and fires', () => {
    const { units, combat, ranger, soldier } = setup();
    const jeep = units.find(u => u.type === 'jeep')!;
    at(ranger, 24, 21); at(jeep, 24, 19);
    orderAttack(combat, [ranger], soldier);
    let firstAt = -1;
    for (let i = 0; i < 20 / DT && firstAt < 0; i++) {
      if (updateCombat(combat, units, DT, always(0.99)).length) firstAt = i * DT;
      updateUnits(units, DT);
    }
    expect(firstAt).toBeGreaterThan(BLOCKED_GRACE);
    expect(hasLineOfFire(ranger, soldier, units, [ranger.id, soldier.id])).toBe(true);
  });
});

describe('rifle up', () => {
  it('raises the weapon without a target, walks slower, and slings again when switched off', () => {
    const { units, combat, ranger, soldier } = setup();
    const a = combat.arms.get(ranger.id)!;
    expect(readyState(combat, [ranger])).toBe('slung');
    expect(readyState(combat, [soldier])).toBe('none');
    expect(setReady(combat, [ranger, soldier], true)).toBe(1);
    expect(readyState(combat, [ranger])).toBe('ready');
    run(units, combat, 1.5);
    expect(a.raise).toBe(1);
    expect(ranger.speed).toBeCloseTo(TYPES.ranger.speed * WEAPONS.rifle.readyWalkSpeed);
    orderMove([ranger], ranger.x - 4 * TS, ranger.y + 2 * TS);
    run(units, combat, 1);
    expect(a.raise).toBe(1);                                      // still up while walking
    setReady(combat, [ranger], false);
    run(units, combat, 1.5);
    expect(a.raise).toBe(0);
    expect(ranger.speed).toBe(TYPES.ranger.speed);
  });

  it('with the rifle up, it stays up while walking into range for an attack', () => {
    const { units, combat, ranger, soldier } = setup();
    const a = combat.arms.get(ranger.id)!;
    setReady(combat, [ranger], true);
    run(units, combat, 1);
    orderAttack(combat, [ranger], soldier);
    let min = 1;
    run(units, combat, 3, always(0.99), () => { min = Math.min(min, a.raise); });
    expect(min).toBe(1);
  });
});

describe('dead health bar', () => {
  it('stays a moment after death, then fades out', () => {
    expect(deadBarAlpha(0)).toBe(1);
    expect(deadBarAlpha(1)).toBe(1);
    expect(deadBarAlpha(1.45)).toBeGreaterThan(0);
    expect(deadBarAlpha(1.45)).toBeLessThan(1);
    expect(deadBarAlpha(3)).toBe(0);
  });
});

import { setStance, stanceOf, notifyAttacked } from '../src/combat/combat';
import { STANCES, STANCE_IDS, DEFAULT_STANCE } from '../src/combat/stances';

describe('stances', () => {
  it('every stance is complete; rangers start aggressive with batons', () => {
    for (const id of STANCE_IDS) { const s = STANCES[id]; expect(s.label).toBeTruthy(); expect(typeof s.pickTarget).toBe('function'); }
    const { combat, ranger, soldier } = setup(true);
    expect(DEFAULT_STANCE).toBe('aggressive');
    expect(stanceOf(combat, [ranger])).toBe('aggressive');
    expect(forceOf(combat, [ranger])).toBe('nonLethal');
    expect(combat.arms.get(ranger.id)!.weapon).toBe('baton');
    expect(stanceOf(combat, [soldier])).toBeNull();
  });

  it('defensive: an enemy in range and in view is left alone', () => {
    const { units, combat, ranger, soldier } = setup();
    at(ranger, 24, 20);
    expect(run(units, combat, 5).length).toBe(0);
    expect(combat.arms.get(ranger.id)!.target).toBeNull();
    expect(soldier.hp).toBe(soldier.maxHp);
  });

  it('aggressive: engages an enemy in range and in view on its own', () => {
    const { units, combat, ranger, soldier } = setup();
    at(ranger, 24, 20);
    setStance(combat, [ranger], 'aggressive');
    const shots = run(units, combat, 5, always(0.1));
    expect(shots.length).toBeGreaterThan(0);
    expect(shots[0].target).toBe(soldier.id);
  });

  it('aggressive: ignores enemies out of range or hidden behind cover, and does not walk off after them', () => {
    const far = setup();
    setStance(far.combat, [far.ranger], 'aggressive');
    const x = far.ranger.x, y = far.ranger.y;
    expect(run(far.units, far.combat, 4).length).toBe(0);         // starting spot is out of range
    expect(Math.hypot(far.ranger.x - x, far.ranger.y - y)).toBeLessThan(TS);
    const hid = setup();
    at(hid.soldier, 23, 10); at(hid.ranger, 23, 19);               // boulder between them
    setStance(hid.combat, [hid.ranger], 'aggressive');
    expect(run(hid.units, hid.combat, 4).length).toBe(0);
  });

  it('aggressive: a move order wins; once there and idle it engages again', () => {
    const { units, combat, ranger } = setup();
    at(ranger, 24, 20);
    setStance(combat, [ranger], 'aggressive');
    run(units, combat, 1);
    expect(combat.arms.get(ranger.id)!.target).not.toBeNull();
    cancelAttack(combat, [ranger]);
    orderMove([ranger], cellCenter(20), cellCenter(21));
    let fired = 0;
    run(units, combat, 0.3, always(0.1), () => {});
    for (let i = 0; i < 1 / DT; i++) { if (updateCombat(combat, units, DT).length && ranger.path.length) fired++; updateUnits(units, DT); }
    expect(fired).toBe(0);                                       // no shooting while walking under orders
    const shots = run(units, combat, 8, always(0.1));
    expect(shots.length).toBeGreaterThan(0);
  });

  it('being shot at: a defensive unit with nothing to do fights back (return-fire hook)', () => {
    const { units, combat, ranger, soldier } = setup();
    notifyAttacked(combat, ranger, soldier);
    expect(combat.arms.get(ranger.id)!.target).toBe(soldier.id);
    // a unit already busy keeps its target
    const citizen = units.find(u => u.type === 'citizen')!;
    notifyAttacked(combat, ranger, citizen);
    expect(combat.arms.get(ranger.id)!.target).toBe(soldier.id);
  });
});

import { segmentHitsHull, registerCover, unregisterCover } from '../src/combat/lineOfFire';
import { BOOTH_X, BOOTH_Y } from '../src/config';

describe('line of fire: jeep hull, booth, barrier', () => {
  it('the jeep blocks along its full length and turns with it', () => {
    const v = { x: 0, y: 0, heading: 0 };
    // a shot crossing 17 px ahead of the centre: inside the long hull, outside the old 14 px circle
    expect(segmentHitsHull({ x: 17, y: -50 }, { x: 17, y: 50 }, v)).toBe(true);
    expect(segmentHitsHull({ x: 0, y: -50 }, { x: 0, y: 50 }, v)).toBe(true);
    expect(segmentHitsHull({ x: -50, y: 17 }, { x: 50, y: 17 }, v)).toBe(false); // past its side
    expect(segmentHitsHull({ x: -50, y: 17 }, { x: 50, y: 17 }, { ...v, heading: Math.PI / 2 })).toBe(true); // turned
  });

  it('the inspection booth blocks', () => {
    const y = (BOOTH_Y + 1) * TS;
    expect(blockerBetween({ x: (BOOTH_X - 3) * TS, y }, { x: (BOOTH_X + 1) * TS + 4, y })?.kind).toBe('booth');
  });

  it('registered cover (the barrier arm) is checked, and COVER decides whether it stops bullets', () => {
    const a = { x: 0, y: 100 }, b = { x: 200, y: 100 };
    registerCover('test-arm', () => [{ kind: 'barrier', rect: { x0: 90, y0: 0, x1: 110, y1: 200 } }]);
    try {
      expect(COVER.barrier).toBe(false);
      expect(blockerBetween(a, b)).toBeNull();          // a thin boom: shot past by default
      COVER.barrier = true;
      expect(blockerBetween(a, b)?.kind).toBe('barrier');
    } finally { COVER.barrier = false; unregisterCover('test-arm'); }
    expect(blockerBetween(a, b)).toBeNull();
  });
});

import { setForce, forceOf, isDown, inReach } from '../src/combat/combat';
import { applySubdual, newResistance, isSubdued, resistanceFraction } from '../src/combat/subdual';
import { GUARD_SPAWNS, isControllable } from '../src/sim/units';

describe('guards', () => {
  it('two guards stand by the checkpoint on our side, under the player\'s command, on the Warden\'s side', () => {
    const { units, combat } = setup();
    const gs = units.filter(u => u.type === 'guard');
    expect(gs.length).toBe(GUARD_SPAWNS.length);
    for (const g of gs) {
      expect(canStand(g.x, g.y, g.r)).toBe(true);
      expect(g.y).toBeGreaterThan((WALL_Y0 + 2) * TS);
      expect(isControllable(g)).toBe(true);
      expect(factionOf('guard')).toBe('warden');
      expect(combat.arms.get(g.id)!.weapon).toBe('pistol');
    }
  });

  it('the pistol is weaker than the rifle; both carry the baton for non-lethal', () => {
    const p = WEAPONS.pistol, r = WEAPONS.rifle;
    expect(p.damage).toBeLessThan(r.damage); expect(p.range).toBeLessThan(r.range); expect(p.accuracy).toBeLessThan(r.accuracy);
    expect(LOADOUTS.guard).toEqual({ lethal: 'pistol', nonLethal: 'baton' });
    expect(LOADOUTS.ranger).toEqual({ lethal: 'rifle', nonLethal: 'baton' });
    expect(WEAPONS.baton.kind).toBe('melee'); expect(WEAPONS.baton.damage).toBe(0); expect(WEAPONS.baton.subdual).toBeGreaterThan(0);
  });

  it('a guard with the pistol walks into its shorter range and shoots', () => {
    const { units, combat, soldier } = setup();
    const g = units.find(u => u.type === 'guard')!;
    orderAttack(combat, [g], soldier);
    let shot: ShotEvent | undefined;
    for (let i = 0; i < 40 / DT && !shot; i++) { shot = updateCombat(combat, units, DT, always(0.1))[0]; updateUnits(units, DT); }
    expect(shot?.weapon).toBe('pistol');
    expect(Math.hypot(g.x - soldier.x, g.y - soldier.y)).toBeLessThanOrEqual(WEAPONS.pistol.range);
    expect(soldier.hp).toBeLessThan(soldier.maxHp);
  });
});

describe('subdual', () => {
  it('fills up to the max and reports the knock-down once', () => {
    const r = newResistance('soldier');
    expect(r.max).toBe(100);
    expect(applySubdual(r, 60)).toEqual({ dealt: 60, downed: false });
    expect(resistanceFraction(r)).toBeCloseTo(0.6);
    expect(applySubdual(r, 60)).toEqual({ dealt: 40, downed: true });
    expect(isSubdued(r)).toBe(true);
    expect(applySubdual(r, 10)).toEqual({ dealt: 0, downed: false });
  });
});

describe('non-lethal force', () => {
  it('the force toggle swaps rifle and baton (put away first, then drawn again)', () => {
    const { units, combat, ranger } = setup();
    const a = combat.arms.get(ranger.id)!;
    setReady(combat, [ranger], true); run(units, combat, 1);
    expect(a.raise).toBe(1);
    expect(forceOf(combat, [ranger])).toBe('lethal');
    expect(setForce(combat, [ranger], 'nonLethal')).toBe(1);
    expect(a.weapon).toBe('baton'); expect(a.raise).toBe(0);
    expect(forceOf(combat, [ranger])).toBe('nonLethal');
    setForce(combat, [ranger], 'lethal');
    expect(a.weapon).toBe('rifle');
  });

  it('with batons, a ranger walks right up, swings, fills the blue bar, and the target drops alive', () => {
    const { units, combat, ranger, soldier } = setup();
    setForce(combat, [ranger], 'nonLethal');
    orderAttack(combat, [ranger], soldier);
    const shots = run(units, combat, 60, lcg(11));
    const swings = shots.filter(s => s.kind === 'melee');
    expect(swings.length).toBe(shots.length);
    expect(swings.some(s => !s.hit) || swings.every(s => s.hit)).toBe(true);
    expect(isDown(combat, soldier)).toBe(true);
    expect(soldier.down).toBe(true);
    expect(isAlive(soldier)).toBe(true);
    expect(soldier.hp).toBe(soldier.maxHp);                       // no wounds from a baton
    expect(combat.resist.get(soldier.id)!.value).toBe(100);
    expect(swings.filter(s => s.downed).length).toBe(1);
    expect(inReach(ranger, soldier, WEAPONS.baton)).toBe(true);    // it walked over to him
    expect(combat.arms.get(ranger.id)!.target).toBeNull();
  });

  it('someone knocked down lies still and can\'t be attacked any more, with either weapon', () => {
    const { units, combat, ranger, soldier } = setup();
    combat.resist.set(soldier.id, { value: 100, max: 100 }); soldier.down = true;
    const x = soldier.x;
    expect(orderAttack(combat, [ranger], soldier)).toBe(0);
    setForce(combat, [ranger], 'nonLethal');
    expect(orderAttack(combat, [ranger], soldier)).toBe(0);
    soldier.path = [{ x: x + 50, y: soldier.y }];
    run(units, combat, 1);
    expect(soldier.x).toBe(x);
  });

  it('a lethal attack stops when the target goes down from someone else\'s baton', () => {
    const { units, combat, soldier } = setup();
    const [r1, r2] = units.filter(u => u.type === 'ranger');
    setForce(combat, [r2], 'nonLethal');
    soldier.hp = soldier.maxHp = 1e9;                             // the rifle can't finish him first
    orderAttack(combat, [r1, r2], soldier);
    run(units, combat, 90, lcg(4));
    expect(isDown(combat, soldier)).toBe(true);
    expect(combat.arms.get(r1.id)!.target).toBeNull();
  });

  it('aggressive with batons goes after an enemy in sight', () => {
    const { units, combat, ranger, soldier } = setup();
    at(soldier, 24, 20); at(ranger, 24, 23);
    setForce(combat, [ranger], 'nonLethal'); setStance(combat, [ranger], 'aggressive');
    const shots = run(units, combat, 8, always(0.1));
    expect(shots.length).toBeGreaterThan(0);
    expect(shots[0].kind).toBe('melee');
  });
});

describe('dizzy stars', () => {
  it('circle evenly on a flat ellipse over the head, half of them in front', () => {
    const { dizzyStars, FX } = effects;
    const a = dizzyStars(0), b = dizzyStars(0.3);
    expect(a.length).toBe(FX.dizzy.stars);
    for (const s of a) { expect(Math.abs(s.x)).toBeLessThanOrEqual(FX.dizzy.rx + 1e-9); expect(Math.abs(s.y)).toBeLessThanOrEqual(FX.dizzy.ry + 1e-9); }
    expect(b[0].x).not.toBeCloseTo(a[0].x); // they move
    const ang = a.map(s => Math.atan2(s.y / FX.dizzy.ry, s.x / FX.dizzy.rx));
    const gap = (Math.PI * 2) / FX.dizzy.stars;
    expect(Math.abs(Math.abs(wrapA(ang[1] - ang[0])) - gap)).toBeLessThan(1e-6);
  });
});
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
