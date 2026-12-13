// Generated sound effects: each is a few short layers (a tone sweep or filtered noise) played through Web Audio.
// Pure data, so there are no audio files to license and the recipes can be unit tested. Sfx.play() turns them into nodes.

export interface Layer {
  kind: 'tone' | 'noise';
  wave?: OscillatorType;      // tone only
  f0: number; f1?: number;    // tone: pitch sweep (Hz); noise: band-pass centre sweep
  q?: number;                 // noise band-pass sharpness
  at?: number;                // s after the sound starts
  dur: number;                // s
  gain: number;               // peak level 0..1
  attack?: number;            // s fade-in (default 0.004)
}

export type SfxName = 'gate' | 'stamp' | 'coin' | 'loss' | 'engine' | 'door' | 'baton' | 'tap' | 'deny';

export const SFX_DEFS: Record<SfxName, { volume: number; layers: Layer[] }> = {
  // boom barrier / sliding gate: low motor whine with a metallic clunk at the end
  gate:   { volume: 0.5, layers: [
    { kind: 'tone', wave: 'sawtooth', f0: 90, f1: 140, dur: 0.9, gain: 0.25, attack: 0.1 },
    { kind: 'noise', f0: 600, q: 1, dur: 0.9, gain: 0.12, attack: 0.1 },
    { kind: 'tone', wave: 'square', f0: 180, f1: 90, at: 0.95, dur: 0.12, gain: 0.35 } ] },
  // rubber stamp: dull thud then a short paper slap
  stamp:  { volume: 0.7, layers: [
    { kind: 'tone', wave: 'sine', f0: 140, f1: 55, dur: 0.14, gain: 0.8 },
    { kind: 'noise', f0: 1800, q: 0.7, at: 0.01, dur: 0.07, gain: 0.35 } ] },
  // money in: two bright blips
  coin:   { volume: 0.4, layers: [
    { kind: 'tone', wave: 'square', f0: 988, dur: 0.07, gain: 0.3 },
    { kind: 'tone', wave: 'square', f0: 1319, at: 0.07, dur: 0.18, gain: 0.3 } ] },
  // money out: a falling, duller pair
  loss:   { volume: 0.4, layers: [
    { kind: 'tone', wave: 'triangle', f0: 392, dur: 0.1, gain: 0.45 },
    { kind: 'tone', wave: 'triangle', f0: 247, f1: 196, at: 0.1, dur: 0.25, gain: 0.45 } ] },
  // engine catching: starter grind, then a rumble that settles
  engine: { volume: 0.5, layers: [
    { kind: 'tone', wave: 'sawtooth', f0: 45, f1: 70, dur: 0.5, gain: 0.3, attack: 0.05 },
    { kind: 'tone', wave: 'sawtooth', f0: 70, f1: 48, at: 0.5, dur: 0.8, gain: 0.3 },
    { kind: 'noise', f0: 300, q: 0.8, dur: 1.2, gain: 0.1, attack: 0.1 } ] },
  // vehicle door: thunk and latch click
  door:   { volume: 0.5, layers: [
    { kind: 'tone', wave: 'sine', f0: 110, f1: 60, dur: 0.12, gain: 0.7 },
    { kind: 'noise', f0: 2500, q: 2, at: 0.08, dur: 0.04, gain: 0.3 } ] },
  // baton hit: sharp crack with a body thump
  baton:  { volume: 0.7, layers: [
    { kind: 'noise', f0: 2200, q: 0.9, dur: 0.06, gain: 0.6 },
    { kind: 'tone', wave: 'sine', f0: 200, f1: 70, dur: 0.12, gain: 0.7 } ] },
  // UI tap: tiny tick
  tap:    { volume: 0.3, layers: [ { kind: 'tone', wave: 'triangle', f0: 880, f1: 660, dur: 0.04, gain: 0.35 } ] },
  // denied at the booth: low double buzz
  deny:   { volume: 0.4, layers: [
    { kind: 'tone', wave: 'square', f0: 150, dur: 0.1, gain: 0.25 },
    { kind: 'tone', wave: 'square', f0: 120, at: 0.14, dur: 0.16, gain: 0.25 } ] },
};

/** Total length of a sound in seconds (when its last layer ends). */
export const lengthOf = (name: SfxName) => Math.max(...SFX_DEFS[name].layers.map(l => (l.at ?? 0) + l.dur));

/** Minimum gap between two plays of the same sound, so a crowd of identical events is one sound, not a wall of them. */
export const MIN_GAP = 0.06;
export const canPlay = (last: number | undefined, now: number) => last === undefined || now - last >= MIN_GAP;
