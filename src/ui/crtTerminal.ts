/**
 * A full-screen phosphor terminal, the checkpoint computer of 1988: a header, numbered tabs, a pane
 * per tab and a close key. The Orders menu and the seal/lore terminal are both built on it.
 * Escape, or the on-screen close key, leaves it; number keys switch tabs. While it is open,
 * keypresses stay here and do not command units.
 */
import { formatDate, GAME_DATE } from '../sim/papers';

export const el = (tag: string, className = '', text = '') => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export interface TerminalTab { id: string; label: string; fill: (pane: HTMLElement) => void }

/** The blinking prompt under a pane's content. */
export const prompt = () => { const p = el('div', 'prompt', '>'); p.append(el('i')); return p; };

export class CrtTerminal {
  private tabs: HTMLButtonElement[] = [];
  private panes: HTMLElement[] = [];

  constructor(private root: HTMLElement, private btn: HTMLButtonElement, sub: string, tabs: TerminalTab[]) {
    // out of the corner cluster, so the terminal stacks above the rest of the HUD
    document.body.appendChild(root);
    root.classList.add('crt-term');

    const head = el('header', 'crt-head');
    const top = el('div', 'top');
    top.append(el('span', '', 'The Ministry'), el('span', '', formatDate(GAME_DATE)));
    head.append(top, el('div', 'sub', sub), el('div', 'rule'));

    const list = el('div', 'tabs');
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', btn.textContent ?? '');
    for (const [i, tab] of tabs.entries()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = `${root.id}-tab-${tab.id}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', `${root.id}-panel-${tab.id}`);
      b.dataset.tab = tab.id;
      b.textContent = `${i + 1} ${tab.label}`;
      b.addEventListener('click', () => this.show(tab.id));
      list.appendChild(b);
      this.tabs.push(b);

      const pane = el('div', 'pane');
      pane.id = `${root.id}-panel-${tab.id}`;
      pane.setAttribute('role', 'tabpanel');
      pane.setAttribute('aria-labelledby', b.id);
      pane.hidden = true;
      tab.fill(pane);
      root.appendChild(pane);
      this.panes.push(pane);
    }

    const foot = el('footer', 'foot');
    const hint = el('div', 'hint', tabs.map((t, i) => `${i + 1} ${t.label.toLowerCase()}`).join(' · '));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = 'Esc close';
    close.addEventListener('click', () => this.close());
    foot.append(hint, close);

    root.prepend(head, list);
    root.appendChild(foot);
    this.show(tabs[0].id);

    btn.addEventListener('click', () => this.toggle());
    window.addEventListener('keydown', e => {
      if (!this.open) return;
      if (e.key === 'Escape') this.close();
      else if (/^[1-9]$/.test(e.key)) {
        const tab = tabs[Number(e.key) - 1];
        if (tab) this.show(tab.id);
      }
      if (e.key !== 'Tab') e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  get open() { return !this.root.hidden; }

  toggle(open = !this.open) {
    this.root.hidden = !open;
    this.btn.setAttribute('aria-expanded', String(open));
    this.btn.classList.toggle('active', open);
    // the terminal covers the game; nothing under it should take a tap or a tab stop
    for (const child of document.body.children) if (child !== this.root) (child as HTMLElement).inert = open;
  }

  close() { this.toggle(false); }

  show(id: string) {
    for (const [i, tab] of this.tabs.entries()) {
      const on = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      this.panes[i].hidden = !on;
    }
  }
}
