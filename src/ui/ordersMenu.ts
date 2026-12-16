/**
 * Orders menu: what the Ministry has ordered, on the full-screen checkpoint terminal.
 * Tabs and lines come from `ORDER_TABS`.
 */
import { ORDER_TABS } from '../sim/orders';
import { CrtTerminal, el, prompt } from './crtTerminal';

export class OrdersMenu extends CrtTerminal {
  private missionList: HTMLUListElement | null;

  constructor() {
    super(document.getElementById('orders') as HTMLElement, document.getElementById('orders-btn') as HTMLButtonElement,
      'Bordertown border terminal', ORDER_TABS.map(tab => ({
        id: tab.id, label: tab.label,
        fill: pane => {
          pane.append(el('p', 'lead', tab.intro));
          const ul = document.createElement('ul');
          tab.entries.forEach((entry, n) => {
            const li = document.createElement('li');
            li.dataset.order = entry.id;
            li.append(el('span', 'num', String(n + 1).padStart(2, '0')), el('span', 'ttl', entry.title), el('span', 'st', 'Active'));
            ul.appendChild(li);
          });
          pane.append(ul, prompt());
        },
      })));
    this.missionList = document.querySelector('#orders-panel-missions ul');
  }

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
}
