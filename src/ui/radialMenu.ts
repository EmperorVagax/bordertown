import { RADIAL, radialSlices, sliceAt, slicePath, polar } from './radial';

/** One option on the ring. `blocked` greys it out and is shown as the reason when tapped. */
export interface RadialOption { id: string; label: string; icon?: string; blocked?: string | null; pick: () => void }

const NS = 'http://www.w3.org/2000/svg';

/**
 * A ring of options around a spot on screen, split evenly between them. Tap a slice to pick it, the
 * centre or anywhere else to close. Reusable: any object hands it a title and a list of options.
 */
export class RadialMenu {
  private backdrop = document.createElement('div');
  private root = document.createElement('div');
  private svg = document.createElementNS(NS, 'svg');
  private title = document.createElement('div');
  private options: RadialOption[] = [];
  private size = (RADIAL.outer + 8) * 2;
  key: string | null = null; // what the menu is open for (the caller's id), null when closed
  onClose = () => {};

  constructor(private toast: (msg: string) => void) {
    this.backdrop.id = 'radial-backdrop';
    this.root.id = 'radial';
    this.title.className = 'ttl';
    this.svg.setAttribute('width', String(this.size)); this.svg.setAttribute('height', String(this.size));
    this.svg.setAttribute('viewBox', `0 0 ${this.size} ${this.size}`);
    this.root.append(this.svg, this.title);
    this.backdrop.hidden = true; this.root.hidden = true;
    this.backdrop.addEventListener('pointerdown', e => { e.preventDefault(); this.close(); });
    this.svg.addEventListener('pointerup', e => this.tap(e));
    this.svg.addEventListener('pointerdown', e => e.preventDefault());
    window.addEventListener('keydown', e => { if (e.key === 'Escape') this.close(); });
    document.body.append(this.backdrop, this.root);
  }

  get open() { return this.key !== null; }

  /** Open at screen point (x, y) in css px. */
  show(key: string, x: number, y: number, title: string, options: RadialOption[]) {
    this.key = key; this.options = options;
    this.title.textContent = title;
    const c = this.size / 2, n = options.length, slices = radialSlices(n);
    this.svg.replaceChildren();
    for (const s of slices) {
      const o = options[s.index], g = document.createElementNS(NS, 'g');
      g.setAttribute('class', `opt${o.blocked ? ' off' : ''}`);
      g.dataset.id = o.id;
      const gap = n > 1 ? RADIAL.gap : 0;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', slicePath(c, c, RADIAL.inner, RADIAL.outer, s.start + gap, s.end - gap, n === 1));
      path.setAttribute('fill-rule', 'evenodd');
      const at = polar(n === 1 ? 0 : s.mid, RADIAL.inner + (RADIAL.outer - RADIAL.inner) * RADIAL.labelAt);
      const ly = n === 1 ? c - (RADIAL.inner + RADIAL.outer) / 2 : c + at.y;
      const lx = n === 1 ? c : c + at.x;
      const icon = document.createElementNS(NS, 'text');
      icon.setAttribute('x', String(lx)); icon.setAttribute('y', String(ly - 4)); icon.setAttribute('class', 'ic');
      icon.textContent = o.icon ?? '';
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('x', String(lx)); label.setAttribute('y', String(ly + 13)); label.setAttribute('class', 'lb');
      label.textContent = o.label;
      g.append(path, icon, label);
      this.svg.appendChild(g);
    }
    const hole = document.createElementNS(NS, 'circle');
    hole.setAttribute('cx', String(c)); hole.setAttribute('cy', String(c)); hole.setAttribute('r', String(RADIAL.inner - 4));
    hole.setAttribute('class', 'hole');
    const x2 = document.createElementNS(NS, 'text');
    x2.setAttribute('x', String(c)); x2.setAttribute('y', String(c + 6)); x2.setAttribute('class', 'x'); x2.textContent = '✕';
    this.svg.append(hole, x2);
    this.backdrop.hidden = false; this.root.hidden = false;
    this.place(x, y);
  }

  /** Keep it on the spot it is for while the camera moves, inside the screen. */
  place(x: number, y: number) {
    const h = this.size / 2, m = 6;
    // phones in portrait: the info panel takes the right side, so the ring docks lower down, centred,
    // above the minimap and button bar, and the panel is kept short (body.radial-docked)
    const docked = window.innerWidth <= RADIAL.dockBelowWidth;
    document.body.classList.toggle('radial-docked', docked);
    this.root.classList.toggle('docked', docked);
    if (docked) { x = window.innerWidth / 2; y = window.innerHeight - RADIAL.dockFromBottom - h; }
    const cx = Math.max(h + m, Math.min(window.innerWidth - h - m, x));
    const cy = Math.max(h + m + 20, Math.min(window.innerHeight - h - m, y));
    this.root.style.left = `${cx - h}px`; this.root.style.top = `${cy - h}px`;
  }

  close() {
    if (!this.open) return;
    this.key = null; this.backdrop.hidden = true; this.root.hidden = true;
    document.body.classList.remove('radial-docked');
    this.onClose();
  }

  private tap(e: PointerEvent) {
    const r = this.svg.getBoundingClientRect();
    const i = sliceAt(this.options.length, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    if (i === null) { this.close(); return; }
    const o = this.options[i];
    if (o.blocked) { this.toast(o.blocked); return; }
    this.close();
    o.pick();
  }
}
