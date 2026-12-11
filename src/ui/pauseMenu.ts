/** What Esc does right now: shut whatever is open first (radial menu, cleanup placing), otherwise toggle pause. */
export function escapeAction(busyClosing: boolean): 'ignore' | 'togglePause' {
  return busyClosing ? 'ignore' : 'togglePause';
}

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

  constructor(private closesFirst: () => boolean = () => false) {
    this.btn.id = 'pause-btn'; this.btn.type = 'button'; this.btn.textContent = '❚❚';
    this.btn.setAttribute('aria-label', 'Pause');
    this.overlay.id = 'pause-overlay'; this.overlay.hidden = true;
    const box = document.createElement('div'); box.className = 'box';
    const h = document.createElement('div'); h.className = 'ttl'; h.textContent = 'Paused';
    this.resume.type = 'button'; this.resume.textContent = 'Resume';
    box.append(h, this.resume); this.overlay.append(box);
    this.btn.addEventListener('click', () => this.set(true));
    this.resume.addEventListener('click', () => this.set(false));
    // capture phase: look before the radial menu / controls close what they have open on the same keypress
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.repeat) return;
      if (escapeAction(!this.paused && this.closesFirst()) === 'togglePause') this.set(!this.paused);
    }, true);
    document.body.append(this.btn, this.overlay);
  }

  set(paused: boolean) {
    if (paused === this.paused) return;
    this.paused = paused;
    this.overlay.hidden = !paused;
    this.btn.hidden = paused;
    this.onChange(paused);
  }
}
