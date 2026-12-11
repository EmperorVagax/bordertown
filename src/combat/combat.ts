/**
 * Combat: who is attacking whom, and the ready -> aim -> fire cycle.
 *
 * State lives here, keyed by unit id, so the movement sim does not need to know about weapons.
 * Each armed unit gets an `Arms` record. An attack order sets its target; every tick the shooter
 *   1. walks until the target is within the weapon's range (weapon slung while walking),
 *   2. stops, turns to face the target and raises the weapon (`raise` 0 -> 1 over readyTime),
 *   3. aims: the aim cone closes (`aim` 0 -> 1 over aimTime),
 *   4. fires: one roll against `hitChance`, damage on a hit (a burst weapon fires `burst` shots
 *      `burstGap` apart, each rolled on its own), then a short cooldown and back to 3,
 * until the target is dead or the order is cancelled; then the weapon is slung again.
 * `updateCombat` returns what happened (shots) so the renderer can draw tracers, blood, etc.
 */
import { canStand, findPath, type Pt } from '../sim/pathfinding';
import { TS } from '../config';
import { cellCenter } from '../world/map';
import { TYPES } from '../sim/templates';
import { layerOf, type Unit } from '../sim/units';
import { PURSUIT, STAGGER, rangeBonus } from './tactics';
import { WEAPONS, loadoutOf, DEFAULT_FORCE, type WeaponDef, type WeaponId, type WeaponPose, type Loadout, type ForceMode } from './weapons';
import { applySubdual, isSubdued, newResistance, type Resistance } from './subdual';
import { applyDamage, isAlive, rollDamage } from './health';
import { areHostileUnits } from './factions';
import { hasLineOfFire } from './lineOfFire';
import { STANCES, DEFAULT_STANCE, SCAN_EVERY, type StanceId } from './stances';

export interface Arms {
  loadout: Loadout;      // its lethal and non-lethal weapons
  mode: ForceMode;       // which one it uses
  weapon: WeaponId;      // the one in use now (= loadout[mode])
  target: number | null; // unit id being attacked
  raise: number;         // 0 = slung on the back, 1 = raised to the shoulder
  aim: number;           // 0..1 progress of the current aim (cone fully closed at 1)
  cooldown: number;      // s left before the next aim can start (or, mid-burst, the next shot)
  burstLeft: number;     // shots still to come in the current burst (0 = next shot needs a fresh aim)
  repath: number;        // s until the path to a firing spot is recomputed
  ready: boolean;        // player's choice: carry the weapon raised even when not attacking (walks slower)
  blocked: number;       // s the target has been in range but hidden behind cover
  stance: StanceId;      // what it does on its own when idle or shot at (see stances.ts)
  scan: number;          // s until the next look around for enemies (aggressive stances)
  auto: boolean;         // the current target was picked by the stance, not ordered by the player
  post: Pt | null;       // where it stood when it went after an enemy on its own; it walks back here after
  returning: boolean;    // on its way back to `post`
}

export interface Combat {
  arms: Map<number, Arms>;
  resist: Map<number, Resistance>; // subdual taken so far, per unit (only those hit with non-lethal force)
  stagger: Map<number, number>;    // s of stagger left, per unit
}

/** One attack: a shot (ranged) or a swing (melee). */
export interface ShotEvent {
  shooter: number; target: number; weapon: WeaponId; kind: 'ranged' | 'melee';
  from: Pt;            // muzzle / tip of the weapon
  to: Pt;              // where it ended up (on the target for a hit, past it for a missed shot)
  hit: boolean; damage: number; killed: boolean;
  subdual: number; downed: boolean; // resistance filled, and whether that knocked the target down
  staggered: boolean;  // the hit staggered the target
}

/** Facing must be within this many radians of the target before the aim can progress. */
export const FACING_TOLERANCE = 0.12;
const REPATH_EVERY = 1;
/** s to wait for cover that moved into the way (a passing vehicle) before repositioning. */
export const BLOCKED_GRACE = 0.6;
/** px: how far an idle unit with a melee weapon looks for enemies to go after (aggressive stance). */
export const MELEE_SIGHT = 5 * 32;
const MELEE_REPATH = 0.3;
/** px: close enough to its post to count as back. */
const RETURN_CLOSE = 10;
/** rad: a swing lands if the target is roughly in front. */
const MELEE_FACING = 0.9;

export function createCombat(units: Unit[]): Combat {
  const c: Combat = { arms: new Map(), resist: new Map(), stagger: new Map() };
  syncArms(c, units);
  return c;
}

/** Give arms to armed units that appeared since, and forget units that left the map for good. */
export function syncArms(c: Combat, units: Unit[]) {
  for (const u of units) {
    if (c.arms.has(u.id)) continue;
    const l = loadoutOf(u.type);
    if (l) c.arms.set(u.id, { loadout: l, mode: DEFAULT_FORCE, weapon: l[DEFAULT_FORCE], target: null, raise: 0, aim: 0, cooldown: 0, burstLeft: 0, repath: 0, ready: false, blocked: 0, stance: DEFAULT_STANCE, scan: 0, auto: false, post: null, returning: false });
  }
  if (c.arms.size || c.resist.size) {
    const live = new Set(units.map(u => u.id));
    for (const id of c.arms.keys()) if (!live.has(id)) c.arms.delete(id);
    for (const id of c.resist.keys()) if (!live.has(id)) c.resist.delete(id);
  }
}

export const weaponDef = (a: Arms): WeaponDef => WEAPONS[a.weapon];

/** Knocked down by non-lethal force (alive, but out of the fight). */
export const isDown = (c: Combat, u: Unit) => isSubdued(c.resist.get(u.id));
/** Alive and on their feet. */
export const canFight = (c: Combat, u: Unit) => isAlive(u) && !isDown(c, u);

/** `a` can be ordered to attack `b`: armed, standing, on foot, and `b` is an enemy on the map still on its feet. */
export function canAttack(c: Combat, a: Unit, b: Unit): boolean {
  return c.arms.has(a.id) && !a.busy && a.vehicle === null && canFight(c, a) && b.vehicle === null && canFight(c, b) && areHostileUnits(a, b);
}

/** Switch the armed units in `list` to lethal or non-lethal force (they put one weapon away and draw the other). */
export function setForce(c: Combat, list: Unit[], mode: ForceMode): number {
  let n = 0;
  for (const u of list) {
    const a = c.arms.get(u.id);
    if (!a) continue;
    n++;
    if (a.mode === mode) continue;
    a.mode = mode; a.weapon = a.loadout[mode]; a.raise = 0; a.aim = 0; a.cooldown = 0; a.burstLeft = 0; a.repath = 0;
  }
  return n;
}

/** The common force mode of the armed units in `list`, 'mixed' if they differ, null if none are armed. */
export function forceOf(c: Combat, list: Unit[]): ForceMode | 'mixed' | null {
  const set = new Set(list.map(u => c.arms.get(u.id)?.mode).filter((m): m is ForceMode => !!m));
  return set.size === 0 ? null : set.size === 1 ? [...set][0] : 'mixed';
}

/** Order every unit in `list` that can to attack `target`. Returns how many took the order. */
export function orderAttack(c: Combat, list: Unit[], target: Unit): number {
  let n = 0;
  for (const u of list) {
    if (!canAttack(c, u, target)) continue;
    const a = c.arms.get(u.id)!;
    if (a.target !== target.id) { a.target = target.id; a.aim = 0; }
    a.auto = false; a.post = null; a.returning = false;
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
  forgetPost(c, list);
}

/** The player has given new orders: forget the post they would walk back to. */
export function forgetPost(c: Combat, list: Unit[]) {
  for (const u of list) { const a = c.arms.get(u.id); if (a) { a.post = null; a.returning = false; } }
}

/**
 * Chance that a shot hits: the weapon's accuracy, better up close and worse far off for guns
 * (RANGE_ACCURACY), and better against someone staggered. The place for cover, shooter skill,
 * target movement, ...
 */
export function hitChance(w: WeaponDef, _shooter: Unit, _target: Unit, dist: number, staggered = false): number {
  const range = w.kind === 'ranged' ? rangeBonus(dist, w.range) : 0;
  return Math.max(0, Math.min(1, w.accuracy + range + (staggered ? STAGGER.hitBonus : 0)));
}

/** Current half-angle of the aim cone (rad), or null when not aiming. */
export function aimCone(a: Arms): number | null {
  if (a.target === null || a.raise < 1 || a.cooldown > 0 || weaponDef(a).kind !== 'ranged') return null;
  return weaponDef(a).coneAngle * (1 - a.aim);
}

/** The rifle's carried and raised poses (each weapon has its own in `look`). */
export const SLUNG: WeaponPose = WEAPONS.rifle.look.slung;
export const AIMED: WeaponPose = WEAPONS.rifle.look.raised;

const ease = (t: number) => t * t * (3 - 2 * t);
/** Pose between carried (raise 0) and drawn (raise 1). For melee, `swing` 0..1 winds the arm back. */
export function weaponPose(raise: number, w: WeaponDef = WEAPONS.rifle, swing = 0): WeaponPose {
  const k = ease(Math.max(0, Math.min(1, raise)));
  const a = w.look.slung, b = w.look.raised;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: a.angle + (b.angle - a.angle) * k - SWING_BACK * swing };
}
/** rad the baton is drawn back over the wind-up before it comes down. */
export const SWING_BACK = 1.5;
/** 0..1 how far a melee weapon is wound back right now (0 for ranged). */
export const swingOf = (a: Arms) => (weaponDef(a).kind === 'melee' && a.target !== null && a.raise >= 1 && a.cooldown <= 0 ? ease(a.aim) : 0);

/** World position of the muzzle for a unit holding weapon `w` with arms `a`. */
export function muzzle(u: Unit, a: Arms): Pt {
  const p = weaponPose(a.raise, weaponDef(a), swingOf(a)), len = weaponDef(a).look.length;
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
    if (dt > reach || dt < TS * 1.5 || !canStand(x, y, u.r, layerOf(u))) continue;
    cand.push({ x, y, score: Math.hypot(x - u.x, y - u.y) });
  }
  cand.sort((a, b) => a.score - b.score);
  let tries = 0;
  for (const c of cand) {
    if (!clearShot(u, t, units, c)) continue;
    const path = findPath(u.x, u.y, u.r, c.x, c.y, layerOf(u));
    if (path) return path;
    if (++tries > 12) break;
  }
  return findPath(u.x, u.y, u.r, t.x, t.y, layerOf(u)) ?? [];
}

/** Within arm's (and baton's) reach: the weapon's reach past both bodies' edges. */
export const inReach = (u: Unit, t: Unit, w: WeaponDef) => Math.hypot(t.x - u.x, t.y - u.y) <= u.r + t.r + w.range;

function fire(c: Combat, u: Unit, a: Arms, t: Unit, rnd: () => number): ShotEvent {
  const w = weaponDef(a);
  const from = muzzle(u, a);
  const dist = Math.hypot(t.x - u.x, t.y - u.y);
  const staggered = (c.stagger.get(t.id) ?? 0) > 0;
  const hit = rnd() < hitChance(w, u, t, dist, staggered);
  let to: Pt, damage = 0, killed = false, subdual = 0, downed = false;
  if (hit) {
    if (w.damage > 0) {
      const r = applyDamage(t, { amount: rollDamage(w.damage, w.damageSpread, rnd), kind: w.damageKind });
      damage = r.dealt; killed = r.killed;
    }
    if (w.subdual > 0 && isAlive(t)) {
      let res = c.resist.get(t.id);
      if (!res) { res = newResistance(t.type); c.resist.set(t.id, res); }
      const r = applySubdual(res, rollDamage(w.subdual, w.damageSpread, rnd) * (staggered ? STAGGER.subdualMul : 1));
      subdual = r.dealt; downed = r.downed;
      if (downed) { t.down = true; t.path = []; t.speedNow = 0; t.selected = false; c.stagger.delete(t.id); t.slowMul = 1; }
    }
    // a hit that leaves them standing staggers them: a baton blow for longer than a bullet
    if (!killed && !downed && isAlive(t)) {
      const d = w.kind === 'melee' ? STAGGER.duration : STAGGER.gunshotDuration;
      c.stagger.set(t.id, Math.max(c.stagger.get(t.id) ?? 0, d)); t.slowMul = STAGGER.speedMul;
    }
    to = { x: t.x + (rnd() - 0.5) * t.r * 0.8, y: t.y + (rnd() - 0.5) * t.r * 0.8 };
  } else if (w.kind === 'melee') {
    to = { x: t.x, y: t.y }; // a swing that misses: dodged
  } else {
    // a near miss: passes beside the target and lands a little beyond it
    const dir = Math.atan2(t.y - from.y, t.x - from.x);
    const side = (rnd() < 0.5 ? -1 : 1) * (t.r + 4 + rnd() * 12), past = 10 + rnd() * 40;
    to = { x: t.x + Math.cos(dir) * past - Math.sin(dir) * side, y: t.y + Math.sin(dir) * past + Math.cos(dir) * side };
  }
  return { shooter: u.id, target: t.id, weapon: a.weapon, kind: w.kind, from, to, hit, damage, killed, subdual, downed, staggered: hit && !killed && !downed };
}

export function updateCombat(c: Combat, units: Unit[], dt: number, rnd: () => number = Math.random): ShotEvent[] {
  syncArms(c, units);
  const byId = new Map(units.map(u => [u.id, u]));
  const shots: ShotEvent[] = [];
  // stagger wears off
  for (const [id, left] of c.stagger) {
    const u = byId.get(id), l = left - dt;
    if (!u || l <= 0) { c.stagger.delete(id); if (u) u.slowMul = 1; continue; }
    c.stagger.set(id, l); u.slowMul = STAGGER.speedMul;
  }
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
    u.speedMul = 1;                                     // sprinting is set below, only while closing in
    const lower = () => { a.aim = 0; a.burstLeft = 0; a.blocked = 0; raiseTo(a.ready ? 1 : 0); };
    if (u.busy) { a.target = null; a.auto = false; lower(); continue; } // on another job (taking a prisoner in)
    a.cooldown = Math.max(0, a.cooldown - dt);
    const t = a.target === null ? undefined : byId.get(a.target);
    const melee = w.kind === 'melee';
    if (!t || !canFight(c, u) || u.vehicle !== null || !canAttack(c, u, t)) {
      a.target = null; lower();
      // done with an enemy it went after on its own (down, dead, gone, or taken in): back to its post
      if (a.post && canFight(c, u) && u.vehicle === null && u.boarding === null) {
        const d = Math.hypot(u.x - a.post.x, u.y - a.post.y);
        if (d <= RETURN_CLOSE) { a.post = null; a.returning = false; }
        else if (!a.returning || !u.path.length) {
          const back = findPath(u.x, u.y, u.r, a.post.x, a.post.y, layerOf(u));
          if (back) { u.path = back; u.bestD = Infinity; u.noProg = 0; a.returning = true; } else { a.post = null; a.returning = false; }
        }
      }
      // idle (no orders at all, or walking back to its post): the stance may pick a target on its own
      a.scan -= dt;
      if (a.scan <= 0 && canFight(c, u) && u.vehicle === null && (!u.path.length || a.returning) && u.boarding === null) {
        a.scan = SCAN_EVERY;
        const pick = STANCES[a.stance].pickTarget({
          self: u, units, range: melee ? MELEE_SIGHT : w.range,
          isEnemy: e => canAttack(c, u, e), clearShot: e => clearShot(u, e, units),
        });
        if (pick) {
          if (!a.post) a.post = { x: u.x, y: u.y }; // remember where it stood
          if (a.returning) { u.path = []; a.returning = false; }
          a.target = pick.id; a.aim = 0; a.repath = 0; a.auto = true;
        }
      }
      continue;
    }

    const dx = t.x - u.x, dy = t.y - u.y, dist = Math.hypot(dx, dy);
    if (melee) {
      // pursuit: sprint at them, baton out when close, wind up while still running, swing once in reach
      if (a.auto && dist > PURSUIT.giveUpAt) { a.target = null; a.auto = false; a.scan = 0; lower(); continue; }
      const reach = u.r + t.r + w.range, near = dist <= reach;
      const moving = t.speedNow > 5;
      raiseTo(dist <= PURSUIT.drawWithin || a.ready ? 1 : 0);
      if (!near || moving) {
        u.speedMul = near ? 1 : PURSUIT.sprintMul;
        a.repath -= dt;
        if (a.repath <= 0 || !u.path.length) {
          // aim a little ahead of a runner
          const lead = Math.min(0.4, dist / 300), lx = t.x + Math.cos(t.heading) * t.speedNow * lead, ly = t.y + Math.sin(t.heading) * t.speedNow * lead;
          u.path = findPath(u.x, u.y, u.r, lx, ly, layerOf(u)) ?? findPath(u.x, u.y, u.r, t.x, t.y, layerOf(u)) ?? [];
          u.bestD = Infinity; u.noProg = 0; a.repath = MELEE_REPATH;
        }
      } else if (u.path.length) u.path = [];
      if (near && !moving) {
        const want = wrap(Math.atan2(dy, dx) - u.heading), turn = TYPES[u.type].turnRate * dt;
        u.heading = wrap(u.heading + Math.max(-turn, Math.min(turn, want)));
      }
      if (a.raise < 1 || a.cooldown > 0) continue;
      if (dist <= reach * PURSUIT.windUpWithin) a.aim = Math.min(1, a.aim + dt / w.aimTime);
      else a.aim = Math.max(0, a.aim - dt / w.aimTime);
      if (a.aim < 1 || !near || Math.abs(wrap(Math.atan2(dy, dx) - u.heading)) > MELEE_FACING) continue;
      shots.push(fire(c, u, a, t, rnd));
      if (canFight(c, t)) notifyAttacked(c, t, u);
      a.aim = 0; a.cooldown = w.cooldown;
      if (!canFight(c, t)) { a.target = null; u.path = []; }
      continue;
    }
    const clear = dist <= w.range && clearShot(u, t, units);
    if (!clear) {
      // an enemy the stance picked by itself is not chased out of range or around cover
      // once engaged, follow them (at a run, no sprint) to keep them in range and in sight, within reason
      if (a.auto && dist > PURSUIT.lethalGiveUpAt) { a.target = null; a.auto = false; a.scan = 0; lower(); continue; }
      // out of range, or something solid in the way: go to a firing spot (weapon slung unless ready)
      a.aim = 0; a.burstLeft = 0;
      if (dist <= w.range) { a.blocked += dt; raiseTo(1); } else { a.blocked = 0; raiseTo(a.ready ? 1 : 0); }
      if (dist <= w.range && a.blocked < BLOCKED_GRACE && !u.path.length) continue; // a jeep driving past: wait a moment
      a.repath -= dt;
      if (a.repath <= 0 || !u.path.length) {
        u.path = approachPath(u, t, w.range, units); u.bestD = Infinity; u.noProg = 0;
        a.repath = t.speedNow > 5 ? PURSUIT.lethalRepath : REPATH_EVERY; // a moving target: keep the path fresh
      }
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
    const followUp = a.burstLeft > 0;                  // mid-burst: the aim already closed, fire again
    if (!followUp) {
      a.aim = Math.min(1, a.aim + dt / w.aimTime);
      if (a.aim < 1) continue;
    }
    shots.push(fire(c, u, a, t, rnd));
    if (canFight(c, t)) notifyAttacked(c, t, u);
    a.burstLeft = followUp ? a.burstLeft - 1 : Math.max(1, w.burst) - 1;
    if (a.burstLeft > 0) { a.aim = 1; a.cooldown = w.burstGap; }
    else { a.aim = 0; a.cooldown = w.cooldown; }
    if (!canFight(c, t)) { a.target = null; a.burstLeft = 0; }
  }
  return shots;
}
