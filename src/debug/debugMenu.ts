import { DEBUG_ACTIONS, type DebugContext } from './actions';

/** The key that opens and closes the debug menu on desktop. */
export const DEBUG_KEY = '`';

/**
 * Debug menu for testing: a small tab on the left edge (or the ` key) opens a panel with one button
 * per DEBUG_ACTIONS entry. It stays out of the normal HUD.
 */
export class DebugMenu {
  private tab = document.createElement('button');
  private panel = document.createElement('div');

  constructor(ctx: () => DebugContext, toast: (msg: string) => void) {
    this.tab.id = 'debug-tab';
    this.tab.textContent = 'DBG';
    this.tab.title = `Debug menu (${DEBUG_KEY})`;
    this.tab.setAttribute('aria-expanded', 'false');
    this.panel.id = 'debug-menu';
    this.panel.className = 'panel';
    this.panel.hidden = true;
    const groups = new Map<string, HTMLElement>();
    for (const a of DEBUG_ACTIONS) {
      let row = groups.get(a.group);
      if (!row) {
        const cap = document.createElement('div');
        cap.className = 'cap'; cap.textContent = a.group;
        row = document.createElement('div');
        row.className = 'row';
        this.panel.append(cap, row);
        groups.set(a.group, row);
      }
      const b = document.createElement('button');
      b.textContent = a.label;
      b.dataset.action = a.id;
      b.addEventListener('click', () => toast(a.run(ctx())));
      row.appendChild(b);
    }
    this.tab.addEventListener('click', () => this.toggle());
    window.addEventListener('keydown', e => { if (e.key === DEBUG_KEY) this.toggle(); });
    document.body.append(this.tab, this.panel);
  }

  get open() { return !this.panel.hidden; }

  toggle(open = !this.open) {
    this.panel.hidden = !open;
    this.tab.setAttribute('aria-expanded', String(open));
    this.tab.classList.toggle('on', open);
  }
}
