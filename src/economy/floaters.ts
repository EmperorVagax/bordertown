/**
 * Floating money numbers ("+$2" in green, "-$5" in red) that rise from where money was made or
 * lost, swaying gently side to side as they fade. Plain data; scenes/MoneyLayer.ts draws them.
 */
import { formatDelta, type Transaction } from './economy';

export const FLOAT = {
  life: 2.2,        // s on screen
  rise: 26,         // world px it climbs over its life
  sway: 3.5,        // world px side to side
  swayHz: 0.9,      // sways per second
  fadeFrom: 0.55,   // fraction of life after which it starts fading
  popIn: 0.15,      // s to grow to full size
  stack: 11,        // world px between numbers that start at the same spot close together in time
  gain: '#7dff6a',
  loss: '#ff5a4a',
} as const;

export interface Floater { x: number; y: number; t: number; text: string; color: string; phase: number }

/** A floater for a transaction, or null when it has no place in the world. */
export function floaterFor(tx: Transaction, existing: readonly Floater[] = []): Floater | null {
  const at = tx.at;
  if (!at) return null;
  // another number just started at the same spot: start this one a little higher so they don't overlap
  const near = existing.filter(f => f.t < 0.6 && Math.abs(f.x - at.x) < 4 && at.y - f.y >= 0 && at.y - f.y < FLOAT.stack * 4).length;
  return { x: at.x, y: at.y - near * FLOAT.stack, t: 0, text: formatDelta(tx.amount), color: tx.amount > 0 ? FLOAT.gain : FLOAT.loss, phase: tx.id * 1.7 };
}

/** Where and how a floater looks `f.t` seconds in. */
export function floaterPose(f: Floater): { x: number; y: number; alpha: number; scale: number; done: boolean } {
  const k = Math.min(1, f.t / FLOAT.life);
  const ease = 1 - (1 - k) * (1 - k); // quick at first, slowing as it drifts up
  const x = f.x + Math.sin(f.t * FLOAT.swayHz * Math.PI * 2 + f.phase) * FLOAT.sway;
  const y = f.y - ease * FLOAT.rise;
  const alpha = k < FLOAT.fadeFrom ? 1 : 1 - (k - FLOAT.fadeFrom) / (1 - FLOAT.fadeFrom);
  const scale = f.t < FLOAT.popIn ? 0.6 + 0.4 * (f.t / FLOAT.popIn) : 1;
  return { x, y, alpha: Math.max(0, alpha), scale, done: f.t >= FLOAT.life };
}
