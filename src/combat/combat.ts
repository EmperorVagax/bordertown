/**
 * Combat: who is attacking whom, and the ready -> aim -> fire cycle.
 *
 * State lives here, keyed by unit id, so the movement sim does not need to know about weapons.
 * Each armed unit gets an `Arms` record. An attack order sets its target; every tick the shooter
 *   1. walks until the target is within the weapon's range (weapon slung while walking),
 *   2. stops, turns to face the target and raises the weapon (`raise` 0 -> 1 over readyTime),
 *   3. aims: the aim cone closes (`aim` 0 -> 1 over aimTime),
 *   4. fires: one roll against `hitChance`, damage on a hit, then a short cooldown and back to 3,
 * until the target is dead or the order is cancelled; then the weapon is slung again.
 * `updateCombat` returns what happened (shots) so the renderer can draw tracers, blood, etc.
 */
import { findPath, freeCellsNear, type Pt } from '../sim/pathfinding';
import { cellCenter } from '../world/map';
import { TYPES } from '../sim/templates';
import type { Unit } from '../sim/units';
import { WEAPONS, weaponOf, type WeaponDef, type WeaponId } from './weapons';
import { applyDamage, isAlive, rollDamage } from './health';
import { areHostile } from './factions';

export interface Arms {
  weapon: WeaponId;
  target: number | null; // unit id being attacked
  raise: number;         // 0 = slung on the back, 1 = raised to the shoulder
  aim: number;           // 0..1 progress of the current aim (cone fully closed at 1)
  cooldown: number;      // s left before the next aim can start
  repath: number;        // s until the path to a target out of range is recomputed
}

export interface Combat { arms: Map<number, Arms> }

export interface ShotEvent {
  shooter: number; target: number; weapon: WeaponId;
  from: Pt;            // muzzle
  to: Pt;              // where the bullet ended up (on the target for a hit, past it for a miss)
  hit: boolean; damage: number; killed: boolean;
}

/** Facing must be within this many radians of the target before the aim can progress. */
export const FACING_TOLERANCE = 0.12;
const REPATH_EVERY = 1;

export function createCombat(units: Unit[]): Combat {
  const c: Combat = { arms: new Map() };
  syncArms(c, units);
  return c;
}

/** Give arms to armed units that appeared since, and forget units that left the map for good. */
export function syncArms(c: Combat, units: Unit[]) {
  for (const u of units) {
    if (c.arms.has(u.id)) continue;
    const w = weaponOf(u.type);
    if (w) c.arms.set(u.id, { weapon: w.id as WeaponId, target: null, raise: 0, aim: 0, cooldown: 0, repath: 0 });
  }
  if (c.arms.size) { const live = new Set(units.map(u => u.id)); for (const id of c.arms.keys()) if (!live.has(id)) c.arms.delete(id); }
}

export const weaponDef = (a: Arms): WeaponDef => WEAPONS[a.weapon];

/** `a` can be ordered to attack `b`: armed, alive, on foot, and `b` is a living enemy on the map. */
export function canAttack(c: Combat, a: Unit, b: Unit): boolean {
  return c.arms.has(a.id) && a.vehicle === null && isAlive(a) && b.vehicle === null && isAlive(b) && areHostile(a.type, b.type);
}

/** Order every unit in `list` that can to attack `target`. Returns how many took the order. */
export function orderAttack(c: Combat, list: Unit[], target: Unit): number {
  let n = 0;
  for (const u of list) {
    if (!canAttack(c, u, target)) continue;
    const a = c.arms.get(u.id)!;
    if (a.target !== target.id) { a.target = target.id; a.aim = 0; }
    a.repath = 0; u.path = []; u.boarding = null;
    n++;
  }
  return n;
}

/** Stop attacking (on a move or stop order). The weapon is slung again over the next moments. */
export function cancelAttack(c: Combat, list: Unit[]) {
  for (const u of list) { const a = c.arms.get(u.id); if (a) { a.target = null; a.aim = 0; } }
}

/**
 * Chance that a shot hits. Today it is just the weapon's accuracy; this is the place for range
 * falloff, cover, shooter skill, target movement, ...
 */
export function hitChance(w: WeaponDef, _shooter: Unit, _target: Unit, _dist: number): number {
  return Math.max(0, Math.min(1, w.accuracy));
}

/** Current half-angle of the aim cone (rad), or null when not aiming. */
export function aimCone(a: Arms): number | null {
  if (a.target === null || a.raise < 1 || a.cooldown > 0) return null;
  return weaponDef(a).coneAngle * (1 - a.aim);
}

/** Where the weapon sits relative to the body, in sprite-local px (x forward, y to the right). */
export interface WeaponPose { x: number; y: number; angle: number }
export const SLUNG: WeaponPose = { x: -6, y: 6, angle: -1.29 };  // across the back, butt at the right hip
export const AIMED: WeaponPose = { x: 0, y: 3.5, angle: 0 };      // butt at the right shoulder, pointing ahead

const ease = (t: number) => t * t * (3 - 2 * t);
export function weaponPose(raise: number): WeaponPose {
  const k = ease(Math.max(0, Math.min(1, raise)));
  return { x: SLUNG.x + (AIMED.x - SLUNG.x) * k, y: SLUNG.y + (AIMED.y - SLUNG.y) * k, angle: SLUNG.angle + (AIMED.angle - SLUNG.angle) * k };
}

/** World position of the muzzle for a unit holding weapon `w` with arms `a`. */
export function muzzle(u: Unit, a: Arms): Pt {
  const p = weaponPose(a.raise), len = weaponDef(a).look.length;
  const lx = p.x + Math.cos(p.angle) * len, ly = p.y + Math.sin(p.angle) * len;
  const c = Math.cos(u.heading), s = Math.sin(u.heading);
  return { x: u.x + c * lx - s * ly, y: u.y + s * lx + c * ly };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A path to a spot from which `t` is comfortably in range: on the straight line from the target
 * back toward the shooter (so it walks the short way, e.g. up to the wall rather than round
 * through the gate), nudged to the nearest open ground. Falls back to walking at the target.
 */
export function approachPath(u: Unit, t: Unit, range: number): Pt[] {
  const d = Math.hypot(u.x - t.x, u.y - t.y) || 1;
  const k = (range * 0.8) / d;
  const px = t.x + (u.x - t.x) * k, py = t.y + (u.y - t.y) * k;
  for (const [cx, cy] of freeCellsNear(px, py, 8)) {
    const x = cellCenter(cx), y = cellCenter(cy);
    if (Math.hypot(x - t.x, y - t.y) > range * 0.95) continue;
    const path = findPath(u.x, u.y, u.r, x, y);
    if (path) return path;
  }
  return findPath(u.x, u.y, u.r, t.x, t.y) ?? [];
}

function fire(u: Unit, a: Arms, t: Unit, rnd: () => number): ShotEvent {
  const w = weaponDef(a);
  const from = muzzle(u, a);
  const dist = Math.hypot(t.x - u.x, t.y - u.y);
  const hit = rnd() < hitChance(w, u, t, dist);
  let to: Pt, damage = 0, killed = false;
  if (hit) {
    const r = applyDamage(t, { amount: rollDamage(w.damage, w.damageSpread, rnd), kind: w.damageKind });
    damage = r.dealt; killed = r.killed;
    to = { x: t.x + (rnd() - 0.5) * t.r * 0.8, y: t.y + (rnd() - 0.5) * t.r * 0.8 };
  } else {
    // a near miss: passes beside the target and lands a little beyond it
    const dir = Math.atan2(t.y - from.y, t.x - from.x);
    const side = (rnd() < 0.5 ? -1 : 1) * (t.r + 4 + rnd() * 12), past = 10 + rnd() * 40;
    to = { x: t.x + Math.cos(dir) * past - Math.sin(dir) * side, y: t.y + Math.sin(dir) * past + Math.cos(dir) * side };
  }
  return { shooter: u.id, target: t.id, weapon: a.weapon, from, to, hit, damage, killed };
}

export function updateCombat(c: Combat, units: Unit[], dt: number, rnd: () => number = Math.random): ShotEvent[] {
  syncArms(c, units);
  const byId = new Map(units.map(u => [u.id, u]));
  const shots: ShotEvent[] = [];
  for (const [id, a] of c.arms) {
    const u = byId.get(id);
    if (!u) continue;
    const w = weaponDef(a);
    const lower = () => { a.aim = 0; a.raise = Math.max(0, a.raise - dt / w.readyTime); };
    a.cooldown = Math.max(0, a.cooldown - dt);
    const t = a.target === null ? undefined : byId.get(a.target);
    if (!t || !isAlive(u) || u.vehicle !== null || !canAttack(c, u, t)) { a.target = null; lower(); continue; }

    const dx = t.x - u.x, dy = t.y - u.y, dist = Math.hypot(dx, dy);
    if (dist > w.range) {                              // walk closer, weapon slung
      lower();
      a.repath -= dt;
      if (a.repath <= 0 || !u.path.length) { u.path = approachPath(u, t, w.range); u.bestD = Infinity; u.noProg = 0; a.repath = REPATH_EVERY; }
      continue;
    }
    if (u.path.length) { u.path = []; }                // in range: stand and shoot
    const want = wrap(Math.atan2(dy, dx) - u.heading);
    const turn = TYPES[u.type].turnRate * dt;
    u.heading = wrap(u.heading + Math.max(-turn, Math.min(turn, want)));
    if (a.raise < 1) { a.raise = Math.min(1, a.raise + dt / w.readyTime); continue; }
    if (a.cooldown > 0) continue;
    if (Math.abs(wrap(Math.atan2(dy, dx) - u.heading)) > FACING_TOLERANCE) continue;
    a.aim = Math.min(1, a.aim + dt / w.aimTime);
    if (a.aim < 1) continue;
    shots.push(fire(u, a, t, rnd));
    a.aim = 0; a.cooldown = w.cooldown;
    if (!isAlive(t)) a.target = null;
  }
  return shots;
}
