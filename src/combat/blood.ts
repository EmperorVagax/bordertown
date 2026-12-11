/**
 * Blood on the ground, as plain data shared by whoever makes it (combat hits) and whoever cleans it up
 * (the cleanup crew). The renderer (scenes/CombatLayer.ts) redraws the decals whenever `version` changes.
 * Pure logic, no Phaser.
 */
import type { Pt } from '../sim/pathfinding';
import { FX, type Blob } from './effects';

export interface Blood {
  blobs: Blob[];
  version: number; // bumped on every change, so the renderer knows to redraw
}

export const createBlood = (): Blood => ({ blobs: [], version: 0 });

/** Splash new blobs; the oldest are dropped past FX.maxDecals. */
export function addBlood(b: Blood, blobs: Blob[]) {
  b.blobs.push(...blobs);
  if (b.blobs.length > FX.maxDecals) b.blobs.splice(0, b.blobs.length - FX.maxDecals);
  b.version++;
}

/** Blobs whose centre lies within `r` px of `p`. */
export const bloodWithin = (b: Blood, p: Pt, r: number): Blob[] =>
  b.blobs.filter(o => Math.hypot(o.x - p.x, o.y - p.y) <= r);

/** Wipe the given blobs off the ground. */
export function removeBlood(b: Blood, gone: Iterable<Blob>) {
  const set = new Set(gone);
  const before = b.blobs.length;
  b.blobs = b.blobs.filter(o => !set.has(o));
  if (b.blobs.length !== before) b.version++;
}

/** Something changed a blob in place (its alpha while being swept): redraw. */
export function touchBlood(b: Blood) { b.version++; }
