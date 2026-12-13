import { settingsSection, type AudioControls } from './pauseMenu';

/** Exit can't close a tab the page didn't open, so: try to close, and if the tab is still here, go back to the title. */
export function exitAction(closed: boolean): 'done' | 'backToTitle' { return closed ? 'done' : 'backToTitle'; }

/** Title screen shown at startup: New Game, Settings (volume), Exit. Same look as the pause menu. */
export class MainMenu {
  private overlay = document.createElement('div');
  open = true;

  constructor(audio: AudioControls, private onStart: () => void) {
    this.overlay.id = 'pause-overlay'; this.overlay.classList.add('main');
    const box = document.createElement('div'); box.className = 'box';
    const ttl = document.createElement('div'); ttl.className = 'ttl'; ttl.textContent = 'Bordertown';
    const btns = document.createElement('div'); btns.className = 'btns';
    const mk = (label: string, fn: () => void) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.addEventListener('click', fn); return b;
    };
    const st = settingsSection(audio, 'Settings · Volume'); st.el.hidden = true;
    const settings = mk('Settings', () => { st.el.hidden = !st.el.hidden; if (!st.el.hidden) st.sync(); });
    const exit = mk('Exit', () => {
      window.close();
      setTimeout(() => { if (exitAction(window.closed) === 'backToTitle') location.reload(); }, 150);
    });
    btns.append(mk('New Game', () => this.close()), settings, exit);
    box.append(ttl, btns, st.el);
    this.overlay.append(box);
    document.body.append(this.overlay);
  }

  private close() { this.open = false; this.overlay.remove(); this.onStart(); }
}
