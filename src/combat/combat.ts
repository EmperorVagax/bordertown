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
import { canStand, findPath, type Pt } from '../sim/pathfinding';
import { TS } from '../config';
import { cellCenter } from '../world/map';
import { TYPES } from '../sim/templates';
import type { Unit } from '../sim/units';
import { WEAPONS, weaponOf, type WeaponDef, type WeaponId } from './weapons';
import { applyDamage, isAlive, rollDamage } from './health';
import { areHostile } from './factions';
import { hasLineOfFire } from './lineOfFire';
import { STANCES, DEFAULT_STANCE, SCAN_EVERY, type StanceId } from './stances';

export interface Arms {
  weapon: WeaponId;
  target: number | null; // unit id being attacked
  raise: number;         // 0 = slung on the back, 1 = raised to the shoulder
  aim: number;           // 0..1 progress of the current aim (cone fully closed at 1)
  cooldown: number;      // s left before the next aim can start
  repath: number;        // s until the path to a firing spot is recomputed
  ready: boolean;        // player's choice: carry the weapon raised even when not attacking (walks slower)
  blocked: number;       // s the target has been in range but hidden behind cover
  stance: StanceId;      // what it does on its own when idle or shot at (see stances.ts)
  scan: number;          // s until the next look around for enemies (aggressive stances)
  auto: boolean;         // the current target was picked by the stance, not ordered by the player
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
/** s to wait for cover that moved into the way (a passing vehicle) before repositioning. */
export const BLOCKED_GRACE = 0.6;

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
    if (w) c.arms.set(u.id, { weapon: w.id as WeaponId, target: null, raise: 0, aim: 0, cooldown: 0, repath: 0, ready: false, blocked: 0, stance: DEFAULT_STANCE, scan: 0, auto: false });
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
    a.auto = false;
    a.repath = 0; u.path = []; u.boarding = null;
    n++;
  }
  return n;
}

/** Rifle up / sling it: armed units in `list` walk with the weapon raised (on) or slung (off). */
export function setReady(c: Combat, list: Unit[], on: boolean): number {
  let n = 0;
  for (const u of list) { const a = c.arms.get(u.id); if (a && u.vehicle === null) { a.ready = on; n++; } }
  return n;
}

/** Set the stance of the armed units in `list`. */
export function setStance(c: Combat, list: Unit[], stance: StanceId): number {
  let n = 0;
  for (const u of list) { const a = c.arms.get(u.id); if (a) { a.stance = stance; a.scan = 0; n++; } }
  return n;
}

/** The common stance of the armed units in `list`, 'mixed' if they differ, null if none are armed. */
export function stanceOf(c: Combat, list: Unit[]): StanceId | 'mixed' | null {
  const set = new Set(list.map(u => c.arms.get(u.id)?.stance).filter((s): s is StanceId => !!s));
  return set.size === 0 ? null : set.size === 1 ? [...set][0] : 'mixed';
}

/**
 * `victim` was shot at by `attacker`. If its stance fights back and it has nothing else to do, it
 * engages the shooter. (Return fire is wired here; nothing shoots at the rangers yet.)
 */
export function notifyAttacked(c: Combat, victim: Unit, attacker: Unit) {
  const a = c.arms.get(victim.id);
  if (!a || a.target !== null || !STANCES[a.stance].retaliate) return;
  if (!canAttack(c, victim, attacker)) return;
  a.target = attacker.id; a.aim = 0; a.repath = 0; a.auto = false; victim.path = []; // fights back like an order: may move to get a shot
}

/** Ready state of the armed units in `list`: none armed, all ready, or not (some slung). */
export function readyState(c: Combat, list: Unit[]): 'none' | 'ready' | 'slung' {
  const arms = list.filter(u => u.vehicle === null).map(u => c.arms.get(u.id)).filter((a): a is Arms => !!a);
  if (!arms.length) return 'none';
  return arms.every(a => a.ready) ? 'ready' : 'slung';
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

/** Can `u` shoot `t` from (x, y)? Only solid cover counts; the shooter and target never block. */
export const clearShot = (u: Unit, t: Unit, units: Unit[], from: Pt = u) => hasLineOfFire(from, t, units, [u.id, t.id]);

/**
 * A path to a firing spot: open ground within range of `t` with a clear line of fire to it,
 * preferring spots close to the shooter and close to the straight line toward the target (so it
 * walks the short way, e.g. up to the wall rather than round through the gate). Falls back to
 * walking at the target when no such spot is found nearby.
 */
export function approachPath(u: Unit, t: Unit, range: number, units: Unit[] = []): Pt[] {
  const reach = range * 0.85;
  const cand: { x: number; y: number; score: number }[] = [];
  const n = Math.ceil(reach / TS);
  const tcx = Math.floor(t.x / TS), tcy = Math.floor(t.y / TS);
  for (let cy = tcy - n; cy <= tcy + n; cy++) for (let cx = tcx - n; cx <= tcx + n; cx++) {
    const x = cellCenter(cx), y = cellCenter(cy);
    const dt = Math.hypot(x - t.x, y - t.y);
    if (dt > reach || dt < TS * 1.5 || !canStand(x, y, u.r)) continue;
    cand.push({ x, y, score: Math.hypot(x - u.x, y - u.y) });
  }
  cand.sort((a, b) => a.score - b.score);
  let tries = 0;
  for (const c of cand) {
    if (!clearShot(u, t, units, c)) continue;
    const path = findPath(u.x, u.y, u.r, c.x, c.y);
    if (path) return path;
    if (++tries > 12) break;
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
    const base = TYPES[u.type].speed;
    if (u.vehicle !== null) a.ready = false;
    const raiseTo = (goal: number) => {
      a.raise = goal > a.raise ? Math.min(goal, a.raise + dt / w.readyTime) : Math.max(goal, a.raise - dt / w.readyTime);
    };
    // walking with the weapon up is slower
    u.speed = base * (a.raise > 0.5 ? w.readyWalkSpeed : 1);
    const lower = () => { a.aim = 0; a.blocked = 0; raiseTo(a.ready ? 1 : 0); };
    a.cooldown = Math.max(0, a.cooldown - dt);
    const t = a.target === null ? undefined : byId.get(a.target);
    if (!t || !isAlive(u) || u.vehicle !== null || !canAttack(c, u, t)) {
      a.target = null; lower();
      // idle (no orders at all): the stance may pick a target on its own
      a.scan -= dt;
      if (a.scan <= 0 && isAlive(u) && u.vehicle === null && !u.path.length && u.boarding === null) {
        a.scan = SCAN_EVERY;
        const pick = STANCES[a.stance].pickTarget({
          self: u, units, range: w.range,
          isEnemy: e => canAttack(c, u, e), clearShot: e => clearShot(u, e, units),
        });
        if (pick) { a.target = pick.id; a.aim = 0; a.repath = 0; a.auto = true; }
      }
      continue;
    }

    const dx = t.x - u.x, dy = t.y - u.y, dist = Math.hypot(dx, dy);
    const clear = dist <= w.range && clearShot(u, t, units);
    if (!clear) {
      // an enemy the stance picked by itself is not chased out of range or around cover
      if (a.auto && (dist > w.range || a.blocked >= BLOCKED_GRACE)) { a.target = null; a.auto = false; a.scan = 0; lower(); continue; }
      // out of range, or something solid in the way: go to a firing spot (weapon slung unless ready)
      a.aim = 0;
      if (dist <= w.range) { a.blocked += dt; raiseTo(1); } else { a.blocked = 0; raiseTo(a.ready ? 1 : 0); }
      if (dist <= w.range && a.blocked < BLOCKED_GRACE && !u.path.length) continue; // a jeep driving past: wait a moment
      a.repath -= dt;
      if (a.repath <= 0 || !u.path.length) { u.path = approachPath(u, t, w.range, units); u.bestD = Infinity; u.noProg = 0; a.repath = REPATH_EVERY; }
      continue;
    }
    a.blocked = 0;
    if (u.path.length) { u.path = []; }                // in range with a clear shot: stand and shoot
    const want = wrap(Math.atan2(dy, dx) - u.heading);
    const turn = TYPES[u.type].turnRate * dt;
    u.heading = wrap(u.heading + Math.max(-turn, Math.min(turn, want)));
    if (a.raise < 1) { a.raise = Math.min(1, a.raise + dt / w.readyTime); continue; }
    if (a.cooldown > 0) continue;
    if (Math.abs(wrap(Math.atan2(dy, dx) - u.heading)) > FACING_TOLERANCE) continue;
    a.aim = Math.min(1, a.aim + dt / w.aimTime);
    if (a.aim < 1) continue;
    shots.push(fire(u, a, t, rnd));
    if (isAlive(t)) notifyAttacked(c, t, u);
    a.aim = 0; a.cooldown = w.cooldown;
    if (!isAlive(t)) a.target = null;
  }
  return shots;
}
