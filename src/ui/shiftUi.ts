import { LOSE_TEXT } from '../campaign/meters';
import { ENDINGS } from '../campaign/endings';
import { formatClock, reportRows, type ShiftReport } from '../campaign/shift';
import type { ShopRow } from '../campaign/upgrades';

/**
 * Day counter and shift clock (top right, beside Orders), the "End shift?" confirm and the
 * end-of-shift report. Tapping the clock asks to end the shift. While a box is open `open` is true
 * and the scene holds the sim.
 */
export class ShiftUi {
  onEnd = () => {};
  onNext = () => {};
  onRestart = () => {};
  /** The upgrade shop's rows, and a purchase (returns true when it went through). */
  getShop: () => ShopRow[] = () => [];
  onBuy: (id: string) => boolean = () => false;
  open = false;
  private btn = document.createElement('button');
  private dayEl = document.createElement('span');
  private clockEl = document.createElement('span');
  private overlay = document.createElement('div');
  private box = document.createElement('div');
  private last = '';
  private fine: () => number = () => 0;

  constructor() {
    this.btn.id = 'shift-btn'; this.btn.type = 'button'; this.btn.hidden = true;
    this.dayEl.className = 'lbl';
    this.btn.append(this.dayEl, this.clockEl);
    this.overlay.id = 'shift-overlay'; this.overlay.hidden = true;
    this.box.className = 'box';
    this.overlay.append(this.box);
    this.btn.addEventListener('click', () => this.confirm());
    const row = document.getElementById('corner-row') ?? document.body;
    row.prepend(this.btn);
    document.body.append(this.overlay);
  }

  /** Called each frame: `remaining` s on the clock, `overtime` s past it. */
  setClock(day: number, remaining: number, overtime: number, getFine: () => number) {
    this.btn.hidden = false;
    this.fine = getFine;
    const ot = overtime > 0;
    const txt = `${day}|${ot ? 'OT ' + formatClock(overtime) : formatClock(remaining)}`;
    if (txt === this.last) return;
    this.last = txt;
    this.dayEl.textContent = `Day ${day}`;
    this.clockEl.textContent = ot ? `OT ${formatClock(overtime)}` : formatClock(remaining);
    this.btn.classList.toggle('ot', ot);
    this.btn.classList.toggle('low', !ot && remaining <= 30);
    this.btn.title = ot ? 'Overtime: tap to end the shift' : 'Shift clock: tap to end the shift';
    this.btn.setAttribute('aria-label', `Day ${day}, ${ot ? 'overtime ' + formatClock(overtime) : formatClock(remaining) + ' left'}. End shift`);
  }

  /** A choice box that holds the sim until answered (a bribe on the counter, for one). */
  ask(title: string, lines: string[], buttons: [string, () => void, boolean?][]) {
    if (this.open) return;
    this.show(title, lines, buttons.map(([l, fn, d]) => [l, () => { this.close(); fn(); }, d] as [string, () => void, boolean?]));
  }

  /** "End shift?" with the cost of closing early, if any. */
  confirm() {
    if (this.open) return;
    const f = this.fine();
    this.show('End shift?', [f > 0 ? `Closing before the clock runs out costs $${f}.` : 'The queue will wait until tomorrow.'],
      [['End shift', () => { this.close(); this.onEnd(); }, f > 0], ['Keep working', () => this.close()]]);
  }

  /** The end-of-shift report; its button starts the next day. */
  showReport(r: ShiftReport) {
    const rows = reportRows(r).map(x => {
      const tr = document.createElement('div'); tr.className = 'rrow';
      const a = document.createElement('span'); a.textContent = x.label;
      const b = document.createElement('span'); b.textContent = x.value; if (x.tone) b.className = x.tone;
      tr.append(a, b); return tr;
    });
    if (r.loseReason) {
      const t = LOSE_TEXT[r.loseReason];
      const p = document.createElement('p'); p.className = 'lose'; p.textContent = `${t.title}. ${t.body}`;
      this.show(`Day ${r.day} report`, [p, ...rows], [['Start a new campaign', () => { this.close(); this.onRestart(); }]]);
      return;
    }
    if (r.ending) {
      const e = ENDINGS[r.ending];
      const p = document.createElement('p'); p.className = 'ending'; p.textContent = e.body;
      this.show(e.title, [p, ...rows], [['Start a new campaign', () => { this.close(); this.onRestart(); }]]);
      return;
    }
    const shop = this.getShop();
    const buttons: [string, () => void, boolean?][] = [[`Start day ${r.day + 1}`, () => { this.close(); this.onNext(); }]];
    if (shop.length) buttons.push([`Upgrades (${shop.filter(x => !x.block).length} available)`, () => this.showShop(r)]);
    this.show(`Day ${r.day} report`, rows, buttons);
  }

  /** The upgrade shop between days: each upgrade with its price or why it is locked; Back returns to the report. */
  showShop(r: ShiftReport) {
    const rows = this.getShop().map(x => {
      const el = document.createElement('div'); el.className = 'shop-row';
      const t = document.createElement('div'); t.className = 'shop-ttl'; t.textContent = x.def.title;
      const d = document.createElement('div'); d.className = 'shop-txt'; d.textContent = x.def.text;
      const b = document.createElement('button'); b.type = 'button';
      b.textContent = x.block ? x.note : `Buy for $${x.def.cost}`;
      b.disabled = !!x.block;
      if (x.block === 'owned') b.classList.add('owned');
      b.addEventListener('click', () => { if (this.onBuy(x.def.id)) this.showShop(r); });
      el.append(t, d, b); return el;
    });
    this.show('Upgrades', rows.length ? rows : ['Nothing to buy yet.'], [['Back to the report', () => this.showReport(r)]]);
  }

  private show(title: string, body: (string | HTMLElement)[], buttons: [string, () => void, boolean?][]) {
    const ttl = document.createElement('div'); ttl.className = 'ttl'; ttl.textContent = title;
    const content = body.map(b => { if (typeof b !== 'string') return b; const p = document.createElement('p'); p.textContent = b; return p; });
    const btns = document.createElement('div'); btns.className = 'btns';
    for (const [label, fn, danger] of buttons) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      if (danger) b.classList.add('danger');
      b.addEventListener('click', fn); btns.append(b);
    }
    this.box.replaceChildren(ttl, ...content, btns);
    this.overlay.hidden = false; this.open = true;
    (btns.firstChild as HTMLButtonElement | null)?.focus();
  }

  private close() { this.overlay.hidden = true; this.open = false; }
}
