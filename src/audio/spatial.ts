// Pure distance -> sound mapping (no Phaser / Web Audio), so it can be unit tested and tuned in one place.
// Distances are measured in half view widths (1 = the screen edge left or right of centre), so zoom is handled for free.

export const SPATIAL = {
  near: 0.5,          // within this the shot is "close": loud, mostly dry
  far: 2.5,           // by here it is as quiet / wet / muffled as it gets before fading out
  maxDist: 5,         // beyond this: near-silent
  maxPan: 0.85,       // |pan| never exceeds this (a hard 1.0 sounds like one ear only)
  panRange: 1.2,      // horizontal offset (half widths) that reaches maxPan
  gain: { near: 1, far: 0.3, max: 0.02 },
  wet: { near: 0.08, far: 0.7 },
  lowpass: { near: 18000, far: 2200 },   // Hz
  pitchSpread: 0.06,  // +-6% playback rate
  reverb: { seconds: 1.8, decay: 3.2 },  // impulse response length and how fast the noise dies away
  sfxVolume: 0.8,
} as const;
export type SpatialCfg = typeof SPATIAL;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** 0 at/inside `near`, 1 at/after `far`, smooth between. */
export const farness = (d: number, c: SpatialCfg = SPATIAL) => smooth(clamp((d - c.near) / (c.far - c.near), 0, 1));

/** Distance in half view widths from the listener (camera centre) to a source. */
export const listenerDistance = (sx: number, sy: number, lx: number, ly: number, halfWidth: number) =>
  Math.hypot(sx - lx, sy - ly) / Math.max(1, halfWidth);

/** Stereo pan -1..1 from the horizontal offset (world px) and the half view width. */
export const panFor = (dx: number, halfWidth: number, c: SpatialCfg = SPATIAL) =>
  clamp(dx / Math.max(1, halfWidth) / c.panRange, -1, 1) * c.maxPan;

/** Volume 0..1 by distance: full when close, falling to `far`, then fading to near-silent at maxDist. */
export function gainFor(d: number, c: SpatialCfg = SPATIAL) {
  if (d <= c.far) return lerp(c.gain.near, c.gain.far, farness(d, c));
  return lerp(c.gain.far, c.gain.max, clamp((d - c.far) / (c.maxDist - c.far), 0, 1));
}

/** Reverb send level: grows with distance. */
export const wetFor = (d: number, c: SpatialCfg = SPATIAL) => lerp(c.wet.near, c.wet.far, farness(d, c));
/** Low-pass cutoff (Hz): far shots are duller. */
export const lowpassFor = (d: number, c: SpatialCfg = SPATIAL) => lerp(c.lowpass.near, c.lowpass.far, farness(d, c));
/** Dry level: goes down as the wet comes up, so total loudness stays steady. */
export const dryFor = (d: number, c: SpatialCfg = SPATIAL) => 1 - wetFor(d, c) * 0.6;
/** Playback rate for a random r in 0..1. */
export const pitchFor = (r: number, c: SpatialCfg = SPATIAL) => 1 + (r * 2 - 1) * c.pitchSpread;

/** Everything one shot needs. */
export function shotParams(sx: number, sy: number, lx: number, ly: number, halfWidth: number, r = 0.5, c: SpatialCfg = SPATIAL) {
  const d = listenerDistance(sx, sy, lx, ly, halfWidth);
  return { d, pan: panFor(sx - lx, halfWidth, c), gain: gainFor(d, c), wet: wetFor(d, c), dry: dryFor(d, c), lowpass: lowpassFor(d, c), rate: pitchFor(r, c) };
}
