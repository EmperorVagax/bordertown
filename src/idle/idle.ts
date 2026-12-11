/**
 * Idle scheduler: rangers, guards and soldiers standing around with nothing to do now and then
 * play one of the animations in anims.ts (a smoke, a look around). They are rare and timed at
 * random per unit so nobody moves in step, and they stop the moment the unit gets anything to
 * do: an order, an attack, its weapon raised, being hit.
 *
 * State lives here, keyed by unit id; the movement and combat sims know nothing about it.
 */
import type { Unit } from '../sim/units';
import type { Combat } from '../combat/combat';
import { isSubdued } from '../combat/subdual';
import { IDLE_ANIMS, IDLE_TYPES, type IdleAnimDef } from './anims';

/** s a unit must stand calm before it may start an animation. */
export const SETTLE = 4;
/** s between two animations of one unit (random in this range). */
export const GAP: [number, number] = [40, 110];
/** s before a unit's very first animation (random, so the map does not start in step). */
export const FIRST_GAP: [number, number] = [12, 80];

export interface IdleRun { def: IdleAnimDef; t: number; dur: number; seed: number }

export interface IdleUnit {
  wait: number;          // s until it may start another animation
  calm: number;          // s it has stood calm
  harm: number;          // damage + subdual taken, last tick (any new hit cancels)
  run: IdleRun | null;   // the animation playing now
  scripted?: boolean;    // started on purpose by another system (playIdle), not by the random schedule
  managed?: boolean;     // run and timed entirely by another system (holdIdle): the scheduler leaves it alone
}

export interface Idle { units: Map<number, IdleUnit> }

export const createIdle = (): Idle => ({ units: new Map() });

const between = (r: [number, number], rnd: () => number) => r[0] + (r[1] - r[0]) * rnd();

/**
 * Standing still with nothing to do: on foot, alive and on its feet, no path, not boarding,
 * not attacking, weapon slung.
 */
export function isCalm(u: Unit, combat?: Combat, anyType = false): boolean {
  if ((!anyType && !IDLE_TYPES.includes(u.type)) || u.vehicle !== null || u.hp <= 0 || u.down) return false;
  if (u.path.length || u.boarding !== null || u.speedNow > 0.5 || u.wander) return false;
  const a = combat?.arms.get(u.id);
  if (a && (a.target !== null || a.raise > 0 || a.ready)) return false;
  if (combat && isSubdued(combat.resist.get(u.id))) return false;
  return true;
}

/** Everything a unit has been hit with so far: lost hp plus non-lethal subdual. */
const harmOf = (u: Unit, combat?: Combat) => (u.maxHp - u.hp) + (combat?.resist.get(u.id)?.value ?? 0);

/** Pick an animation this unit's type may play, by weight. */
export function pickAnim(u: Unit, rnd: () => number, list: readonly IdleAnimDef[] = IDLE_ANIMS): IdleAnimDef | null {
  const ok = list.filter(d => !d.types || d.types.includes(u.type));
  const total = ok.reduce((s, d) => s + d.weight, 0);
  let r = rnd() * total;
  for (const d of ok) { if ((r -= d.weight) < 0) return d; }
  return ok[ok.length - 1] ?? null;
}

/** Advance every unit's idle state by dt; starts, plays and cancels animations. */
export function updateIdle(idle: Idle, units: Unit[], combat: Combat | undefined, dt: number, rnd: () => number = Math.random) {
  const live = new Set<number>();
  for (const u of units) {
    if (idle.units.get(u.id)?.managed) { live.add(u.id); continue; } // someone else's (a prisoner's life)
    const scripted = !!idle.units.get(u.id)?.scripted;
    if (!IDLE_TYPES.includes(u.type) && !scripted) continue;
    live.add(u.id);
    let s = idle.units.get(u.id);
    if (!s) { s = { wait: between(FIRST_GAP, rnd), calm: 0, harm: harmOf(u, combat), run: null }; idle.units.set(u.id, s); }
    const harm = harmOf(u, combat), hit = harm > s.harm;
    s.harm = harm;
    if (hit || !isCalm(u, combat, scripted)) { s.run = null; s.calm = 0; s.scripted = false; continue; } // busy: stop at once
    s.calm += dt;
    if (s.run) {
      s.run.t += dt;
      if (s.run.t >= s.run.dur) { s.run = null; s.scripted = false; s.wait = between(GAP, rnd); }
      continue;
    }
    if (!IDLE_TYPES.includes(u.type)) continue; // played its scripted animation; no random ones of its own
    s.wait -= dt;
    if (s.wait > 0 || s.calm < SETTLE) continue;
    const def = pickAnim(u, rnd);
    if (!def) { s.wait = between(GAP, rnd); continue; }
    s.run = { def, t: 0, dur: between(def.duration, rnd), seed: rnd() };
  }
  for (const id of idle.units.keys()) if (!live.has(id)) idle.units.delete(id);
}

/**
 * Play the animation `animId` on `u` now, for anyone (also types without idle animations of their own,
 * such as the cleanup crew). It plays while the unit stays calm, like any idle animation, and is
 * cancelled the same way. Returns the run, or null if there is no such animation.
 */
export function playIdle(idle: Idle, u: Unit, animId: string, rnd: () => number = Math.random, list: readonly IdleAnimDef[] = IDLE_ANIMS): IdleRun | null {
  const def = list.find(d => d.id === animId);
  if (!def) return null;
  const run: IdleRun = { def, t: 0, dur: between(def.duration, rnd), seed: rnd() };
  const prev = idle.units.get(u.id);
  idle.units.set(u.id, { wait: prev?.wait ?? between(GAP, rnd), calm: prev?.calm ?? 0, harm: Math.max(prev?.harm ?? 0, harmOf(u)), run, scripted: true });
  return run;
}

/**
 * Hand `u`'s idle animation to another system: it plays `animId` now and only that system advances it
 * (`run.t`) and ends it (`dropIdle`). The scheduler never cancels it, so it plays whatever state the
 * unit is in (a prisoner still counts as knocked out, so isCalm would not let one smoke).
 */
export function holdIdle(idle: Idle, u: Unit, animId: string, rnd: () => number = Math.random, list: readonly IdleAnimDef[] = IDLE_ANIMS): IdleRun | null {
  const def = list.find(d => d.id === animId);
  if (!def) return null;
  const run: IdleRun = { def, t: 0, dur: between(def.duration, rnd), seed: rnd() };
  idle.units.set(u.id, { wait: 0, calm: 0, harm: harmOf(u), run, managed: true });
  return run;
}
/** Stop a held animation (holdIdle); the unit goes back to the normal schedule, if it has one. */
export function dropIdle(idle: Idle, id: number) { if (idle.units.get(id)?.managed) idle.units.delete(id); }

/** The animation a unit is playing, or null. */
export const idleRun = (idle: Idle, id: number): IdleRun | null => idle.units.get(id)?.run ?? null;

/** Visual body turn (radians) to add to the unit's sprite rotation; 0 when not looking around. */
export function idleTurn(idle: Idle, id: number): number {
  const r = idleRun(idle, id);
  return r?.def.turn ? r.def.turn(r.t, r.dur, r.seed) : 0;
}
