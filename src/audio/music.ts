import Phaser from 'phaser';
import trackUrl from '../assets/audio/border-watch.mp3';
import { clamp01, effectiveVolume, loadMusicState, saveMusicState, type MusicState } from './musicState';

const TRACK = 'music-border-watch';

/** Background music: one looping track. Call load() in preload, then start() once; playback begins on the
 *  first tap/key (browsers, mobile especially, block audio before a user gesture). */
export class Music {
  private state: MusicState = loadMusicState();
  private sound?: Phaser.Sound.BaseSound;
  onMuteChange: () => void = () => {};
  private wanted = false;     // start() was called; play as soon as audio is unlocked

  constructor(private scene: Phaser.Scene) {}

  static load(scene: Phaser.Scene) { scene.load.audio(TRACK, trackUrl); }

  start() {
    this.sound = this.scene.sound.add(TRACK, { loop: true, volume: effectiveVolume(this.state) });
    this.wanted = true;
    const sm = this.scene.sound;
    if (sm.locked) sm.once(Phaser.Sound.Events.UNLOCKED, () => this.play());
    else this.play();
  }

  private play() {
    if (this.wanted && !this.state.paused && this.sound && !this.sound.isPlaying) this.sound.play();
  }

  /** For the pause menu: pause() on open, resume() on close. */
  pause() { this.state.paused = true; this.sound?.pause(); }
  resume() { this.state.paused = false; if (this.sound?.isPaused) this.sound.resume(); else this.play(); }

  setVolume(v: number) { this.state.volume = clamp01(v); this.apply(); }
  get volume() { return this.state.volume; }
  get muted() { return this.state.muted; }
  setMuted(m: boolean) { this.state.muted = m; this.apply(); }
  toggleMute() { this.setMuted(!this.state.muted); return this.state.muted; }

  private apply() {
    (this.sound as Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound | undefined)?.setVolume(effectiveVolume(this.state));
    saveMusicState(this.state);
    this.onMuteChange();
  }
}
