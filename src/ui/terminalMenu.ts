/**
 * The checkpoint terminal: look up each country's official passport seal, and read the Ministry's
 * files. Data from `src/sim/terminal.ts`; seals drawn by `seals.ts`, the same as on the passport.
 */
import { LORE, SEAL_REGISTRY } from '../sim/terminal';
import { CrtTerminal, el, prompt } from './crtTerminal';
import { sealSvg } from './seals';

export class TerminalMenu extends CrtTerminal {
  constructor() {
    super(document.getElementById('terminal') as HTMLElement, document.getElementById('terminal-btn') as HTMLButtonElement,
      'Bordertown border terminal · archive', [
        { id: 'seals', label: 'Seals', fill: pane => {
          pane.append(el('p', 'lead', 'Registry of official passport seals'));
          const ul = document.createElement('ul');
          SEAL_REGISTRY.forEach(s => {
            const li = document.createElement('li');
            li.className = 'seal';
            li.dataset.country = s.country;
            const img = el('span', 'seal-img');
            img.innerHTML = sealSvg(s.country);
            const txt = el('span', 'ttl');
            txt.append(el('span', 'nm', s.name), el('span', 'ds', s.seal));
            li.append(img, txt);
            ul.appendChild(li);
          });
          pane.append(ul, el('p', 'lead note', 'A passport is genuine only if its seal matches the country printed on it.'), prompt());
        } },
        { id: 'lore', label: 'Files', fill: pane => {
          pane.append(el('p', 'lead', 'Ministry files cleared for border staff'));
          const ul = document.createElement('ul');
          LORE.forEach((f, n) => {
            const li = document.createElement('li');
            li.className = 'file';
            const d = document.createElement('details');
            const sum = document.createElement('summary');
            sum.append(el('span', 'num', String(n + 1).padStart(2, '0')), el('span', 'ttl', f.title));
            d.append(sum, ...f.body.map(p => el('p', 'body', p)));
            li.append(d);
            ul.appendChild(li);
          });
          pane.append(ul, prompt());
        } },
      ]);
  }
}
