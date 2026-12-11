/**
 * Combat effects as plain data (no rendering): blood decals, tracer / impact settings.
 * The renderer (scenes/CombatLayer.ts) turns these into pixels; tweak the look here.
 */
import type { Pt } from '../sim/pathfinding';

export interface Blob { x: number; y: number; r: number; alpha: number; color: number; age?: number } // age: s on the ground (drying)

export const FX = {
  blood: { color: 0x7a0f0f, dark: 0x4a0808, pool: 6.5, drops: [4, 8] as [number, number], spray: 24 },
  aimCone: { color: 0xfff3c4, length: 40 }, // world px in front of the muzzle
  tracer: { color: 0xffe9a8, life: 0.12, width: 1.4 },
  muzzleFlash: { color: 0xfff1b0, life: 0.07, r: 3.5 },
  impactDust: { color: 0xcdbb92, count: 6, life: 0.5 },
  hitFlash: 0.16,
  subdual: { color: 0x4aa3ff, text: '#7cc0ff', flash: 0x6aa8ff, swingArc: 0xe8eef8 }, // non-lethal: blue bar, blue numbers          // s the target's sprite blinks red on a hit
  floatText: { life: 0.9, rise: 16 },
  deadBarFade: [1.2, 0.5] as [number, number], // s a dead unit's health bar stays, then s to fade out
  dizzy: { stars: 3, rx: 7, ry: 2.6, above: 5, speed: 3.2, size: 2.2, color: 0xffe066 }, // circling stars over the knocked out
  // blood dries slowly: it stays fresh for a while, darkens to a dull brown, then fades away (s)
  bloodDry: { freshFor: 45, darkenOver: 150, fadeFrom: 180, fadeOver: 300, driedColor: 0x3b2116, redrawEvery: 2 },
  maxDecals: 600,          // oldest blood blobs are dropped past this
} as const;

/**
 * A splat of blood on the ground where a hit landed: a pool under the target and droplets
 * thrown away from the shooter (`dir` = direction the bullet travelled).
 */
export function bloodSplat(at: Pt, dir: number, rnd: () => number = Math.random, severity = 1): Blob[] {
  const b = FX.blood;
  const out: Blob[] = [];
  const k = Math.max(0.4, Math.min(2, severity));
  out.push({ x: at.x + (rnd() - 0.5) * 3, y: at.y + (rnd() - 0.5) * 3, r: b.pool * k * (0.8 + rnd() * 0.4), alpha: 0.85, color: b.dark });
  out.push({ x: at.x + Math.cos(dir) * 2, y: at.y + Math.sin(dir) * 2, r: b.pool * k * 0.7, alpha: 0.9, color: b.color });
  const n = b.drops[0] + Math.floor(rnd() * (b.drops[1] - b.drops[0] + 1));
  for (let i = 0; i < n; i++) {
    const a = dir + (rnd() - 0.5) * 1.1, d = 4 + rnd() * b.spray * k;
    out.push({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, r: 0.6 + rnd() * 1.6 * k, alpha: 0.7 + rnd() * 0.3, color: rnd() < 0.5 ? b.color : b.dark });
  }
  return out;
}

/** Opacity of a dead unit's health bar `t` seconds after death: stays a moment, then fades to 0. */
export function deadBarAlpha(t: number): number {
  const [stay, fade] = FX.deadBarFade;
  return 1 - Math.max(0, Math.min(1, (t - stay) / fade));
}

/**
 * Where the dizzy stars over a knocked-out person are at time `t` (s), relative to the spot above
 * their head: evenly spaced on a flat ellipse, circling. `front` is true for stars on the near side
 * (drawn bigger and brighter).
 */
export function dizzyStars(t: number, d = FX.dizzy): { x: number; y: number; front: boolean }[] {
  const out = [];
  for (let i = 0; i < d.stars; i++) {
    const a = t * d.speed + (i * Math.PI * 2) / d.stars;
    out.push({ x: Math.cos(a) * d.rx, y: Math.sin(a) * d.ry, front: Math.sin(a) > 0 });
  }
  return out;
}

/** 0 fresh .. 1 fully darkened, for a blob `age` s old. */
export const dryness = (age: number, d = FX.bloodDry) => Math.max(0, Math.min(1, (age - d.freshFor) / d.darkenOver));
/** How much of its own alpha a blob `age` s old still shows: 1, then down to 0 as it fades. */
export const dryFade = (age: number, d = FX.bloodDry) => Math.max(0, Math.min(1, 1 - (age - d.fadeFrom) / d.fadeOver));
/** s after which a blob has dried up completely and can go. */
export const dryGoneAt = (d = FX.bloodDry) => d.fadeFrom + d.fadeOver;

const mix = (a: number, b: number, k: number) => {
  const ch = (c: number, s: number) => (c >> s) & 255, l = (x: number, y: number) => Math.round(x + (y - x) * k);
  return (l(ch(a, 16), ch(b, 16)) << 16) | (l(ch(a, 8), ch(b, 8)) << 8) | l(ch(a, 0), ch(b, 0));
};
/** How a blob looks now: its colour darkened toward dried blood, and its alpha faded with age. */
export function bloodLook(b: Blob, d = FX.bloodDry): { color: number; alpha: number } {
  const age = b.age ?? 0;
  return { color: mix(b.color, d.driedColor, dryness(age, d)), alpha: b.alpha * dryFade(age, d) };
}
