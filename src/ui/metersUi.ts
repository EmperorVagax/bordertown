import { METER_IDS, METER_LABELS, METERS, type MeterId } from '../campaign/meters';

/**
 * Security, Trade and Trust as three thin bars under the funds row (top right). Compact for phones:
 * one row, short labels; the exact value is in the title and aria label, and in the end-of-shift report.
 */
export class MetersUi {
  readonly el = document.createElement('div');
  private bars = new Map<MeterId, { fill: HTMLElement; item: HTMLElement }>();

  constructor() {
    this.el.id = 'meters'; this.el.className = 'panel'; this.el.hidden = true;
    for (const id of METER_IDS) {
      const item = document.createElement('div'); item.className = 'm';
      const lbl = document.createElement('span'); lbl.className = 'lbl'; lbl.textContent = METER_LABELS[id];
      const bar = document.createElement('span'); bar.className = 'bar';
      const fill = document.createElement('span'); fill.className = 'fill'; fill.dataset.m = id;
      bar.append(fill); item.append(lbl, bar); this.el.append(item);
      this.bars.set(id, { fill, item });
    }
    const row = document.getElementById('corner-row');
    if (row) row.after(this.el); else document.body.append(this.el);
  }

  /** Show the meters' values (0 to 100). `change` flashes the meters that just moved. */
  set(meters: Record<MeterId, number>, change: Partial<Record<MeterId, number>> = {}) {
    this.el.hidden = false;
    for (const id of METER_IDS) {
      const b = this.bars.get(id)!; const v = meters[id];
      b.fill.style.width = `${Math.max(0, Math.min(100, v))}%`;
      b.item.classList.toggle('low', v <= METERS.low);
      b.item.setAttribute('aria-label', `${METER_LABELS[id]} ${v} of 100`);
      b.item.title = `${METER_LABELS[id]}: ${v}`;
      const d = change[id];
      if (d) { b.item.classList.remove('up', 'down'); void b.item.offsetWidth; b.item.classList.add(d > 0 ? 'up' : 'down'); }
    }
  }
}
