// Quiet paper rustle while the inspector checks papers. Pure scheduling (no Phaser / Web Audio), so it can be unit tested.
// Each active check gets one voice: a random delay, then the clip plays to its end, then a short random gap and again,
// so the rustle runs through the whole check without ever overlapping itself. When the check stops, the voice is cut cleanly.

import { SPATIAL, type SpatialCfg } from './spatial';

export const PAPER = {
  volume: 0.12,                       // relative to normal SFX loudness: a faint background sound
  firstDelay: [0.15, 0.9] as const,   // s after the check starts before the first rustle
  gap: [0.3, 1.6] as const,           // s of quiet between two rustles
};

/** Its own distance mapping (the gunshot one is untouched): audible only close to the camera centre, fading out by 1 half view width, hard panned by position. Distances are in half view widths. */
export const PAPER_SPATIAL = {
  ...SPATIAL,
  near: 0.1, far: 0.5, maxDist: 0.9,
  panRange: 0.4, maxPan: 1,
  gain: { near: 1, far: 0.12, max: 0 },
} as unknown as SpatialCfg;

/** Starts one rustle; calls `onEnd` when it finishes by itself. Returns a stop function, or null if nothing could play. */
export type StartPaper = (id: number, onEnd: () => void) => (() => void) | null;

interface Voice { wait: number; stop: (() => void) | null }

export class PaperChecks {
  private voices = new Map<number, Voice>();
  constructor(private start: StartPaper, private rnd: () => number = Math.random) {}

  private between(r: readonly [number, number]) { return r[0] + (r[1] - r[0]) * this.rnd(); }

  /** Call every frame with the ids being checked right now (none while nothing is, or while paused you simply don't call). */
  update(active: Iterable<number>, dt: number) {
    const now = new Set(active);
    for (const [id, v] of this.voices) if (!now.has(id)) { v.stop?.(); this.voices.delete(id); }
    for (const id of now) {
      let v = this.voices.get(id);
      if (!v) { v = { wait: this.between(PAPER.firstDelay), stop: null }; this.voices.set(id, v); }
      if (v.stop) continue;                       // still playing: let it finish
      v.wait -= dt;
      if (v.wait > 0) continue;
      const voice = v;
      voice.stop = this.start(id, () => { voice.stop = null; voice.wait = this.between(PAPER.gap); });
      if (!voice.stop) voice.wait = this.between(PAPER.gap); // could not play (muted, locked): try again later
    }
  }

  /** Cut every voice (e.g. on scene shutdown). */
  stopAll() { for (const v of this.voices.values()) v.stop?.(); this.voices.clear(); }
  get count() { return this.voices.size; }
}
