/**
 * Idle animations: small things a soldier or guard does now and then while standing around with
 * no orders. Add one by adding an entry to `IDLE_ANIMS`; the scheduler in idle.ts picks from this
 * list at random (by `weight`) and the IdleLayer draws whatever the entry asks for.
 *
 *   turn   body turn offset (radians, + = clockwise) at `t` seconds into a run of `dur` seconds.
 *          Visual only: the unit's real heading is untouched, so cancelling snaps straight back.
 *   smoke  a cigarette pose at `t`: where the hand is (0 = down by the hip, 1 = at the mouth), how
 *          brightly the tip glows, whether smoke is being breathed out, and how visible it is.
 */
import type { UnitType } from '../sim/templates';

export interface SmokePose {
  hand: number;     // 0 lowered .. 1 at the mouth
  glow: number;     // 0..1 brightness of the lit tip (flares on a drag)
  exhale: number;   // 0..1 how hard smoke is breathed out right now (0 = not)
  alpha: number;    // 0..1 the cigarette fades in when lit and out when flicked away
}

export interface IdleAnimDef {
  id: string;
  weight: number;                 // relative chance of being picked
  duration: [number, number];     // s, picked at random in this range for each run
  types?: readonly UnitType[];    // who does it (default: every type in IDLE_TYPES)
  turn?: (t: number, dur: number, seed: number) => number;
  smoke?: (t: number, dur: number) => SmokePose;
}

/** Who has idle animations at all. */
export const IDLE_TYPES: readonly UnitType[] = ['ranger', 'guard', 'soldier'];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (k: number) => { k = clamp01(k); return k * k * (3 - 2 * k); };

/** Hold a pose with eased moves between keys: [time fraction, value][] sorted by time. */
export function keyframes(keys: readonly [number, number][], k: number): number {
  if (k <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [k1, v1] = keys[i];
    if (k <= k1) { const [k0, v0] = keys[i - 1]; return v0 + (v1 - v0) * ease((k - k0) / (k1 - k0 || 1)); }
  }
  return keys[keys.length - 1][1];
}

/** s per drag: hand up, a pull on the cigarette, hand down, breathe out, wait. */
export const DRAG_CYCLE = 4.2;
const UP = 0.45, PULL = 0.9, DOWN = 0.45;

export function smokePose(t: number, dur: number): SmokePose {
  const alpha = clamp01(t / 0.4) * clamp01((dur - t) / 0.6);
  if (t >= dur - 0.6) return { hand: 0, glow: 0.2, exhale: 0, alpha }; // flicked away at the end
  const c = t % DRAG_CYCLE;
  let hand: number, glow = 0.3, exhale = 0;
  if (c < UP) hand = ease(c / UP);
  else if (c < UP + PULL) { hand = 1; glow = 0.3 + 0.7 * Math.sin(Math.PI * (c - UP) / PULL); }
  else if (c < UP + PULL + DOWN) hand = 1 - ease((c - UP - PULL) / DOWN);
  else hand = 0;
  const after = c - (UP + PULL);                         // breathe out while the hand comes down
  if (after >= 0 && after < 1.3) exhale = 1 - after / 1.3;
  return { hand, glow, exhale, alpha };
}

export const IDLE_ANIMS: readonly IdleAnimDef[] = [
  {
    id: 'smoke', weight: 2, duration: [11, 17],
    smoke: smokePose,
  },
  {
    // a slow look left and right, then back to the front
    id: 'lookAround', weight: 3, duration: [4.5, 6.5],
    turn: (t, dur, seed) => {
      const s = seed < 0.5 ? 1 : -1, a = 0.75 + seed * 0.3;
      return s * keyframes([[0, 0], [0.18, a], [0.38, a], [0.62, -a * 0.9], [0.82, -a * 0.9], [1, 0]], t / dur);
    },
  },
  {
    // a quick glance over one shoulder
    id: 'glance', weight: 2, duration: [2, 3],
    turn: (t, dur, seed) => (seed < 0.5 ? 1 : -1) * keyframes([[0, 0], [0.25, 1.1], [0.7, 1.1], [1, 0]], t / dur),
  },
];
