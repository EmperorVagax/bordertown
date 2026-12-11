/**
 * Reusable 90s CRT message popup, centred on screen. `show()` queues a message; tap/click, Enter,
 * Space or Esc skips the typewriter, then dismisses. While open it swallows keys (so Esc does not
 * pause) and `open` is true so the scene can hold the sim.
 */
import { createQueue, dismiss, enqueue, revealedChars, sliceLines, totalChars, type CrtMessage } from './popupLogic';

export class CrtPopup {
  private root = document.createElement('div');
  private screen = document.createElement('div');
  private text = document.createElement('div');
  private hint = document.createElement('div');
  private queue = createQueue();
  private start = 0;
  private raf = 0;
  onChange: (open: boolean) => void = () => {};

  constructor() {
    this.root.id = 'crt-popup'; this.root.hidden = true;
    this.root.setAttribute('role', 'alertdialog'); this.root.setAttribute('aria-modal', 'true');
    this.screen.className = 'screen'; this.text.className = 'txt'; this.hint.className = 'hint';
    this.screen.append(this.text, this.hint);
    this.root.append(this.screen);
    document.body.append(this.root);
    this.root.addEventListener('click', () => this.advance());
    window.addEventListener('keydown', e => {
      if (!this.open) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { if (!e.repeat) this.advance(); }
      if (e.key !== 'Tab') e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  get open() { return !this.root.hidden; }

  show(msg: CrtMessage) {
    const wasOpen = this.open;
    enqueue(this.queue, msg);
    if (!wasOpen) this.present();
  }

  private present() {
    const m = this.queue.current;
    this.root.hidden = !m;
    cancelAnimationFrame(this.raf);
    if (!m) { this.onChange(false); return; }
    this.screen.classList.toggle('amber', m.tone === 'amber');
    this.start = performance.now();
    this.onChange(true);
    this.paint();
  }

  private paint = () => {
    const m = this.queue.current;
    if (!m) return;
    const total = totalChars(m.lines), n = revealedChars(total, (performance.now() - this.start) / 1000);
    const lines = sliceLines(m.lines, n);
    this.text.replaceChildren(...lines.map((l, i) => {
      const p = document.createElement(i === 0 ? 'h2' : 'p');
      p.textContent = l;
      return p;
    }));
    const done = n >= total;
    this.hint.textContent = done ? 'TAP OR ENTER TO CONTINUE_' : '';
    if (!done) this.raf = requestAnimationFrame(this.paint);
  };

  private advance() {
    const m = this.queue.current;
    if (!m) return;
    if (revealedChars(totalChars(m.lines), (performance.now() - this.start) / 1000) < totalChars(m.lines)) {
      this.start = -1e9; // finish the typing first
      this.paint();
      return;
    }
    dismiss(this.queue);
    this.present();
  }
}
