/**
 * Orders menu: a full-screen phosphor terminal, the checkpoint computer of 1988.
 * Tabs and lines come from `ORDER_TABS`. Escape, or the on-screen close key, leaves it.
 * While it is open, keypresses stay here and do not command units.
 */
import { ORDER_TABS } from '../sim/orders';
import { formatDate, GAME_DATE } from '../sim/papers';

const el = (tag: string, className = '', text = '') => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export class OrdersMenu {
  private root = document.getElementById('orders') as HTMLElement;
  private btn = document.getElementById('orders-btn') as HTMLButtonElement;
  private tabs: HTMLButtonElement[] = [];
  private missionList: HTMLUListElement | null = null;

  constructor() {
    // out of the corner cluster, so the terminal stacks above the rest of the HUD
    document.body.appendChild(this.root);

    const head = el('header', 'crt-head');
    const top = el('div', 'top');
    top.append(el('span', '', 'The Ministry'), el('span', '', formatDate(GAME_DATE)));
    head.append(top, el('div', 'sub', 'Halvik border terminal'), el('div', 'rule'));

    const list = el('div', 'tabs');
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', 'Orders');
    for (const [i, tab] of ORDER_TABS.entries()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = `orders-tab-${tab.id}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', `orders-panel-${tab.id}`);
      b.dataset.tab = tab.id;
      b.textContent = `${i + 1} ${tab.label}`;
      b.addEventListener('click', () => this.show(tab.id));
      list.appendChild(b);
      this.tabs.push(b);

      const pane = el('div', 'pane');
      pane.id = `orders-panel-${tab.id}`;
      pane.setAttribute('role', 'tabpanel');
      pane.setAttribute('aria-labelledby', b.id);
      pane.hidden = true;
      pane.append(el('p', 'lead', tab.intro));
      const ul = document.createElement('ul');
      if (tab.id === 'missions') this.missionList = ul;
      tab.entries.forEach((entry, n) => {
        const li = document.createElement('li');
        li.dataset.order = entry.id;
        li.append(el('span', 'num', String(n + 1).padStart(2, '0')), el('span', 'ttl', entry.title), el('span', 'st', 'Active'));
        ul.appendChild(li);
      });
      const prompt = el('div', 'prompt', '>');
      prompt.append(el('i'));
      pane.append(ul, prompt);
      this.root.appendChild(pane);
    }

    const foot = el('footer', 'foot');
    const hint = el('div', 'hint', '1 missions · 2 regulations');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = 'Esc close';
    close.addEventListener('click', () => this.close());
    foot.append(hint, close);

    this.root.prepend(head, list);
    this.root.appendChild(foot);
    this.show(ORDER_TABS[0].id);

    this.btn.addEventListener('click', () => this.toggle());
    window.addEventListener('keydown', e => {
      if (!this.open) return;
      if (e.key === 'Escape') this.close();
      else if (e.key === '1' || e.key === '2') {
        const tab = ORDER_TABS[Number(e.key) - 1];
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

  /** Live mission objectives, listed after the standing orders of the Missions tab. */
  setMissions(lines: string[]) {
    if (!this.missionList) return;
    this.missionList.querySelectorAll('li[data-mission]').forEach(n => n.remove());
    lines.forEach(l => {
      const li = document.createElement('li');
      li.dataset.mission = '1';
      li.append(el('span', 'num', '>>'), el('span', 'ttl', l), el('span', 'st', 'Active'));
      this.missionList!.appendChild(li);
    });
  }

  show(id: string) {
    for (const tab of this.tabs) {
      const on = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      const pane = document.getElementById(tab.getAttribute('aria-controls')!);
      if (pane) pane.hidden = !on;
    }
  }
}
