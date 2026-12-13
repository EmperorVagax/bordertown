import Phaser from 'phaser';
import shot1 from '../assets/audio/gunshot-1.mp3';
import shot2 from '../assets/audio/gunshot-2.mp3';
import paper from '../assets/audio/paper-bag.mp3';
import { SPATIAL, shotParams } from './spatial';
import { PAPER_SPATIAL } from './paperSound';
import { clamp01 } from './musicState';
import { SFX_DEFS, canPlay, type SfxName } from './synth';

const KEYS = ['sfx-gunshot-1', 'sfx-gunshot-2'];
const PAPER_KEY = 'sfx-paper-bag';
const SKIP_BELOW = 0.03;   // gain too low to bother with

/** Positional sound effects on the same Web Audio context as Phaser: pan, distance volume, low-pass and a shared reverb. */
export class Sfx {
  volume: number = SPATIAL.sfxVolume;
  private ctx?: AudioContext;
  private master?: GainNode;
  private reverb?: ConvolverNode;
  private paused = false;
  private lastPlayed = new Map<SfxName, number>();

  /** `isMuted` is the music's mute, so one switch silences everything. */
  constructor(private scene: Phaser.Scene, private isMuted: () => boolean = () => false) {}

  static load(scene: Phaser.Scene) { scene.load.audio(KEYS[0], shot1); scene.load.audio(KEYS[1], shot2); scene.load.audio(PAPER_KEY, paper); }

  setVolume(v: number) { this.volume = clamp01(v); this.updateMaster(); }
  /** Pause menu: freezes sounds (and their reverb tails) mid-play; also silences new ones. */
  pause() { this.paused = true; this.ctx?.suspend(); }
  resume() { this.paused = false; this.ctx?.resume(); }
  /** Call after a mute change so shots already playing follow. */
  updateMaster() { if (this.master) this.master.gain.value = this.isMuted() ? 0 : this.volume; }

  private setup() {
    const sm = this.scene.sound as Phaser.Sound.WebAudioSoundManager;
    if (!sm.context) return false;           // HTML5 audio fallback or no audio: no positional sound
    if (this.ctx) return true;
    this.ctx = sm.context;
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = impulse(this.ctx);
    this.reverb.connect(this.master);
    return true;
  }

  /** Play a gunshot at a world position; loudness, pan and reverb follow the camera. */
  playAt(x: number, y: number) {
    if (this.paused || this.scene.sound.locked || !this.setup() || !this.ctx || !this.master || !this.reverb) return;
    this.updateMaster();
    if (this.master.gain.value <= 0) return;
    const cam = this.scene.cameras.main;
    const p = shotParams(x, y, cam.worldView.centerX, cam.worldView.centerY, cam.worldView.width / 2, Math.random());
    if (p.gain < SKIP_BELOW) return;
    const buf = this.scene.cache.audio.get(KEYS[Math.random() < 0.5 ? 0 : 1]) as AudioBuffer | undefined;
    if (!buf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = p.rate;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = p.lowpass;
    const pan = ctx.createStereoPanner(); pan.pan.value = p.pan;
    const level = ctx.createGain(); level.gain.value = p.gain;
    const dry = ctx.createGain(); dry.gain.value = p.dry;
    const wet = ctx.createGain(); wet.gain.value = p.wet;
    src.connect(lp); lp.connect(pan); pan.connect(level);
    level.connect(dry); dry.connect(this.master);
    level.connect(wet); wet.connect(this.reverb);
    src.onended = () => { src.disconnect(); lp.disconnect(); pan.disconnect(); level.disconnect(); dry.disconnect(); wet.disconnect(); };
    src.start();
  }

  /** A generated effect (see synth.ts). With a world position it is panned and quieted by distance; without, it is a plain UI sound. */
  play(name: SfxName, at?: { x: number; y: number }) {
    if (this.paused || this.scene.sound.locked || !this.setup() || !this.ctx || !this.master) return;
    this.updateMaster();
    if (this.master.gain.value <= 0) return;
    const ctx = this.ctx, def = SFX_DEFS[name], now = ctx.currentTime;
    if (!canPlay(this.lastPlayed.get(name), now)) return;
    let gain = def.volume, pan = 0, lowpass = 18000;
    if (at) {
      const cam = this.scene.cameras.main;
      const p = shotParams(at.x, at.y, cam.worldView.centerX, cam.worldView.centerY, cam.worldView.width / 2, 0.5, PAPER_SPATIAL);
      gain *= p.gain; pan = p.pan; lowpass = p.lowpass;
      if (gain < 0.01) return;
    }
    this.lastPlayed.set(name, now);
    const out = ctx.createGain(); out.gain.value = gain;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = lowpass;
    const sp = ctx.createStereoPanner(); sp.pan.value = pan;
    out.connect(lp); lp.connect(sp); sp.connect(this.master);
    let end = now;
    for (const l of def.layers) {
      const t0 = now + (l.at ?? 0), t1 = t0 + l.dur, atk = l.attack ?? 0.004;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(l.gain, t0 + Math.min(atk, l.dur / 2));
      env.gain.exponentialRampToValueAtTime(0.0001, t1);
      env.connect(out);
      let src: AudioScheduledSourceNode;
      if (l.kind === 'tone') {
        const o = ctx.createOscillator(); o.type = l.wave ?? 'sine';
        o.frequency.setValueAtTime(l.f0, t0);
        if (l.f1) o.frequency.exponentialRampToValueAtTime(l.f1, t1);
        o.connect(env); src = o;
      } else {
        const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx); n.loop = true;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = l.q ?? 1;
        bp.frequency.setValueAtTime(l.f0, t0);
        if (l.f1) bp.frequency.exponentialRampToValueAtTime(l.f1, t1);
        n.connect(bp); bp.connect(env); src = n;
      }
      src.start(t0); src.stop(t1 + 0.02);
      end = Math.max(end, t1 + 0.02);
    }
    setTimeout(() => { out.disconnect(); lp.disconnect(); sp.disconnect(); }, (end - now + 0.2) * 1000);
  }

  /** One quiet paper rustle at a world position. `onEnd` fires when it finishes by itself; returns a stop function (null if nothing played). */
  playPaperAt(x: number, y: number, gainMul: number, onEnd: () => void): (() => void) | null {
    if (this.paused || this.scene.sound.locked || !this.setup() || !this.ctx || !this.master) return null;
    this.updateMaster();
    if (this.master.gain.value <= 0) return null;
    const cam = this.scene.cameras.main;
    const p = shotParams(x, y, cam.worldView.centerX, cam.worldView.centerY, cam.worldView.width / 2, 0.5, PAPER_SPATIAL);
    const gain = p.gain * gainMul;
    if (gain < 0.01) return null;   // too far away to hear
    const buf = this.scene.cache.audio.get(PAPER_KEY) as AudioBuffer | undefined;
    if (!buf) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = p.lowpass;
    const pan = ctx.createStereoPanner(); pan.pan.value = p.pan;
    const level = ctx.createGain(); level.gain.value = gain;
    src.connect(lp); lp.connect(pan); pan.connect(level); level.connect(this.master);
    let done = false;
    const free = () => { src.disconnect(); lp.disconnect(); pan.disconnect(); level.disconnect(); };
    src.onended = () => { free(); if (!done) { done = true; onEnd(); } };
    src.start();
    return () => { if (done) return; done = true; src.onended = null; try { src.stop(); } catch { /* already stopped */ } free(); };
  }
}

let noise: AudioBuffer | undefined;
function noiseBuffer(ctx: AudioContext) {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

/** Procedural reverb: stereo noise with an exponential decay. */
function impulse(ctx: AudioContext) {
  const { seconds, decay } = SPATIAL.reverb;
  const len = Math.floor(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return ir;
}
