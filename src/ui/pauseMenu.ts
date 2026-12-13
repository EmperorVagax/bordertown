/** What Esc does right now: shut whatever is open first (radial menu, cleanup placing), otherwise toggle pause. */
export function escapeAction(busyClosing: boolean, handled = false): 'ignore' | 'togglePause' {
  return busyClosing || handled ? 'ignore' : 'togglePause';
}

/** What the Settings section controls (the Music class fits this). */
export interface AudioControls { volume: number; muted: boolean; setVolume(v: number): void; setMuted(m: boolean): void; pause(): void; resume(): void }

/**
 * Pause: Esc or the small button top right freezes the sim; Esc again or Resume continues.
 * `closesFirst` says whether Esc has something else to close (that thing's own handler closes it, we stay out of the way).
 */
export class PauseMenu {
  private btn = document.createElement('button');
  private overlay = document.createElement('div');
  private resume = document.createElement('button');
  paused = false;
  onChange: (paused: boolean) => void = () => {};

  constructor(private closesFirst: () => boolean = () => false, private audio?: AudioControls) {
    this.btn.id = 'pause-btn'; this.btn.type = 'button'; this.btn.textContent = '❚❚';
    this.btn.setAttribute('aria-label', 'Pause');
    this.overlay.id = 'pause-overlay'; this.overlay.hidden = true;
    const box = document.createElement('div'); box.className = 'box';
    const h = document.createElement('div'); h.className = 'ttl'; h.textContent = 'Paused';
    this.resume.type = 'button'; this.resume.textContent = 'Resume';
    box.append(h, this.resume);
    if (audio) { const st = settingsSection(audio); this.syncSettings = st.sync; box.append(st.el); }
    this.overlay.append(box);
    this.btn.addEventListener('click', () => this.set(true));
    this.resume.addEventListener('click', () => this.set(false));
    // capture phase: look before the radial menu / controls close what they have open on the same keypress
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.repeat || this.locked) return;
      if (escapeAction(!this.paused && this.closesFirst(), e.defaultPrevented) === 'togglePause') this.set(!this.paused);
    }, true);
    (document.getElementById('corner-row') ?? document.body).append(this.btn);
    document.body.append(this.overlay);
  }

  private syncSettings = () => {};
  /** While the main menu is up Esc must not open Pause. */
  locked = false;

  /** `showOverlay` false: freeze the sim without the Pause box or audio pause (used behind the main menu). */
  set(paused: boolean, showOverlay = true) {
    if (paused === this.paused) return;
    this.paused = paused;
    this.overlay.hidden = !paused || !showOverlay;
    this.btn.hidden = paused;
    if (paused && showOverlay) { this.syncSettings(); this.audio?.pause(); } else if (!paused && showOverlay) this.audio?.resume();
    this.onChange(paused);
  }
}

/** Volume slider and a mute button (saved by the audio module). Shared by the pause and main menus. */
export function settingsSection(a: AudioControls, caption = 'Settings · Volume') {
  const el = document.createElement('div'); el.className = 'set';
  const cap = document.createElement('div'); cap.className = 'cap'; cap.textContent = caption;
  const row = document.createElement('div'); row.className = 'row';
  const slider = document.createElement('input');
  slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.step = '1';
  slider.value = String(Math.round(a.volume * 100)); slider.setAttribute('aria-label', 'Volume');
  const mute = document.createElement('button'); mute.type = 'button';
  const syncMute = () => { mute.textContent = a.muted ? 'Unmute' : 'Mute'; mute.classList.toggle('on', a.muted); };
  slider.addEventListener('input', () => a.setVolume(Number(slider.value) / 100));
  mute.addEventListener('click', () => { a.setMuted(!a.muted); syncMute(); });
  const sync = () => { slider.value = String(Math.round(a.volume * 100)); syncMute(); }; // M key may have changed it
  syncMute();
  row.append(slider, mute); el.append(cap, row);
  return { el, sync };
}
