/**
 * Sprint stamina. A double tap / double right click on a move target makes the selected soldiers sprint
 * there; sprinting drains stamina, walking or standing recovers it. At zero they are winded and drop back
 * to a walk until stamina climbs back to `resumeAt` (so it doesn't flicker), then the sprint carries on.
 * Plain data and pure functions; tune here.
 */
import { PURSUIT } from '../combat/tactics';

export const STAMINA = {
  max: 100,
  drain: 20,            // per second while sprinting (5 s of sprint from full)
  recoverWalk: 10,      // per second while walking
  recoverIdle: 25,      // per second standing still
  resumeAt: 25,         // winded units sprint again once stamina is back to this
  sprintMul: PURSUIT.sprintMul, // speed factor while sprinting: the same sprint the pursuit uses
  doubleTapMs: 320,     // two move orders within this are a double tap
  doubleTapPx: 28,      // css px: and within this distance of each other
  fadeDelay: 0.8,       // s the bar stays after stamina is full, then it fades out
  fadeTime: 0.5,        // s the fade takes
};

export interface Stamina { value: number; max: number; sprint: boolean; winded: boolean; active: boolean }

export const newStamina = (): Stamina => ({ value: STAMINA.max, max: STAMINA.max, sprint: false, winded: false, active: false });
export const staminaFraction = (s: Stamina) => Math.max(0, Math.min(1, s.value / s.max));

/** Advance one tick. `moving`: the unit has somewhere to go. Returns true while it is actually sprinting. */
export function stepStamina(s: Stamina, moving: boolean, dt: number): boolean {
  if (!moving) s.sprint = false;                         // arrived or stopped: the order is spent
  const sprinting = s.sprint && moving && !s.winded;
  if (sprinting) {
    s.value = Math.max(0, s.value - STAMINA.drain * dt);
    if (s.value <= 0) { s.winded = true; return false; }
    return true;
  }
  s.value = Math.min(s.max, s.value + (moving ? STAMINA.recoverWalk : STAMINA.recoverIdle) * dt);
  if (s.winded && s.value >= STAMINA.resumeAt) s.winded = false;
  return false;
}

/** Bar opacity: fully shown until it has been full for `fadeDelay`, then fades over `fadeTime`. */
export function staminaBarAlpha(s: Stamina, fullFor: number): number {
  if (s.value < s.max) return 1;
  const k = (fullFor - STAMINA.fadeDelay) / STAMINA.fadeTime;
  return Math.max(0, Math.min(1, 1 - k));
}

/** Is this move order a second tap on the same spot soon after the last one? */
export function isDoubleTap(prev: { t: number; x: number; y: number } | null, t: number, x: number, y: number, dpr = 1): boolean {
  return !!prev && t - prev.t <= STAMINA.doubleTapMs && Math.hypot(x - prev.x, y - prev.y) <= STAMINA.doubleTapPx * dpr;
}
