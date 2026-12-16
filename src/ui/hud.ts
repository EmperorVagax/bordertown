import { WORLD_W, WORLD_H } from '../config';
import type { Unit } from '../sim/units';
import { TYPES, isVehicle, isControllable, onMap } from '../sim/units';
import type { View } from '../input/view';
import { STANCES, STANCE_IDS, type StanceId } from '../combat/stances';
import type { ForceMode } from '../combat/weapons';
import { formatMoney } from '../economy/economy';
import { OrdersMenu } from './ordersMenu';
import { TerminalMenu } from './terminalMenu';
import { CrtPopup } from './crtPopup';

/** What the soldier toolbar shows for the current selection; null when no armed unit on foot is selected. */
export interface SoldierState { ready: boolean; stance: StanceId | 'mixed'; force: ForceMode | 'mixed'; weaponName: string }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** DOM overlay: action buttons, selection readout, minimap, hints. */
export class Hud {
  selectMode = false;
  onAll = () => {}; onClear = () => {}; onStop = () => {}; onExit = () => {}; onGate = () => {}; onReady = () => {};
  onCleanup = () => {};
  onStance = (_s: StanceId) => {};
  onForce = () => {};
  onMinimap = (_wx: number, _wy: number) => {};
  onPersonClose = () => {};
  onWatchList = () => {}; // the Watch list button in the passport window
  onApprove = () => {}; onDeny = () => {};
  private decisionBar = $('decision');
  onSearchSpot = (_id: string) => {};
  onSearchDone = () => {};
  private carSearch = $('carsearch');
  private lastSearch = '';
  private person = $('person-col');
  private personDim = $('person-dim');
  private personItems = $('person-items');
  private lastItems = '';
  private personBody = $('person-body');
  private lastPerson = '';
  private mini = $<HTMLCanvasElement>('mini');
  private mctx = this.mini.getContext('2d')!;
  private info = $('selinfo');
  private modeBtn = $<HTMLButtonElement>('btn-mode');
  private exitBtn = $<HTMLButtonElement>('btn-exit');
  private readyBtn = $<HTMLButtonElement>('btn-ready');
  private forceBtn = $<HTMLButtonElement>('btn-force');
  private soldierGroup = $('soldier-tools');
  private stanceBtns = new Map<StanceId, HTMLButtonElement>();
  private gateBtn = $<HTMLButtonElement>('btn-gate');
  private cleanupBtn = $<HTMLButtonElement>('btn-cleanup');
  private ctxBar = $('ctxbar'); // contextual actions, shown above the main bar when they apply
  private toastEl = $('toast');
  private toastTimer = 0;
  private lastInfo = '';
  private fundsEl = $('funds');
  private fundsVal = $('funds-val');
  private missionEl = $('mission');
  private missionLines = $('mission-lines');
  /** Created before the pause menu so its Esc handling runs first while a message is open. */
  popup = new CrtPopup();
  orders!: OrdersMenu;
  terminal!: TerminalMenu;

  constructor(private terrain: HTMLCanvasElement) {
    this.modeBtn.addEventListener('click', () => this.setSelectMode(!this.selectMode));
    $('btn-all').addEventListener('click', () => this.onAll());
    $('btn-clear').addEventListener('click', () => this.onClear());
    $('btn-stop').addEventListener('click', () => this.onStop());
    this.exitBtn.addEventListener('click', () => this.onExit());
    $('btn-approve').addEventListener('click', () => this.onApprove());
    $('btn-deny').addEventListener('click', () => this.onDeny());
    $('person-close').addEventListener('click', () => this.onPersonClose());
    // the passport is redrawn as it changes, so its buttons are caught here
    this.personBody.addEventListener('click', e => { if ((e.target as HTMLElement).closest('[data-act=watch]')) this.onWatchList(); });
    this.readyBtn.addEventListener('click', () => this.onReady());
    this.forceBtn.addEventListener('click', () => this.onForce());
    // one button per stance, built from the stance list so new stances appear by themselves
    const group = $('stance-btns');
    for (const id of STANCE_IDS) {
      const st = STANCES[id], b = document.createElement('button');
      b.innerHTML = `<span class="ic">${st.icon}</span>${st.label}`;
      b.title = st.hint; b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => this.onStance(id));
      group.appendChild(b); this.stanceBtns.set(id, b);
    }
    this.gateBtn.addEventListener('click', () => this.onGate());
    this.cleanupBtn.addEventListener('click', () => this.onCleanup());
    let dragging = false;
    const move = (e: PointerEvent) => {
      const r = this.mini.getBoundingClientRect();
      this.onMinimap(((e.clientX - r.left) / r.width) * WORLD_W, ((e.clientY - r.top) / r.height) * WORLD_H);
    };
    this.mini.addEventListener('pointerdown', e => { dragging = true; this.mini.setPointerCapture(e.pointerId); move(e); });
    this.mini.addEventListener('pointermove', e => { if (dragging) move(e); });
    const end = () => { dragging = false; };
    this.mini.addEventListener('pointerup', end);
    this.mini.addEventListener('pointercancel', end);
    this.orders = new OrdersMenu();
    this.terminal = new TerminalMenu();
  }

  setSelectMode(on: boolean) {
    this.selectMode = on;
    this.modeBtn.classList.toggle('active', on);
    this.modeBtn.setAttribute('aria-pressed', String(on));
    this.toast(on ? 'Select mode: tap units or drag a box. Tap empty ground when done.' : 'Move mode: tap ground to move, drag to pan.');
  }

  /** Show the road barrier's state on its button (pressed look while it is down). */
  setGate(down: boolean) {
    this.gateBtn.classList.toggle('closed', down);
    this.gateBtn.setAttribute('aria-pressed', String(down));
    this.gateBtn.lastChild!.textContent = down ? 'Open' : 'Close';
    this.gateBtn.title = down ? 'Raise the road barrier (G)' : 'Lower the road barrier: stops vehicles (G)';
  }

  /**
   * The cleanup button: `placing` (pressed look: the next tap on the map picks the spot), `out` (the crews
   * are all out on jobs) or `ready`.
   */
  setCleanup(state: 'ready' | 'placing' | 'out') {
    const b = this.cleanupBtn;
    if (b.dataset.state === state) return;
    b.dataset.state = state;
    b.classList.toggle('active', state === 'placing');
    b.classList.toggle('busy', state === 'out');
    b.setAttribute('aria-pressed', String(state === 'placing'));
    b.lastChild!.textContent = state === 'placing' ? 'Cancel' : state === 'out' ? 'Crews out' : 'Cleanup';
  }

  /** Show the Approve / Deny buttons while a traveller at the booth waits for the player's call. */
  setDecision(on: boolean) { this.decisionBar.hidden = !on; }
  /**
   * The car search panel: one big button per spot, ticked once searched, a fill bar on the spot being searched,
   * and a button to let the car through. null hides it. The buttons are rebuilt only when the state changes.
   */
  showCarSearch(st: { spots: { id: string; label: string; done: boolean; busy: boolean; k: number }[]; title: string; anyBusy: boolean } | null) {
    const key = st ? JSON.stringify(st) : '';
    if (key === this.lastSearch) return;
    this.lastSearch = key;
    this.carSearch.hidden = !st;
    if (!st) { this.carSearch.replaceChildren(); return; }
    const title = document.createElement('div'); title.className = 'cs-title'; title.textContent = st.title;
    const grid = document.createElement('div'); grid.className = 'cs-spots';
    for (const sp of st.spots) {
      const b = document.createElement('button'); b.type = 'button';
      b.textContent = sp.done ? `✓ ${sp.label}` : sp.label;
      b.disabled = sp.done || st.anyBusy;
      b.classList.toggle('busy', sp.busy);
      if (sp.busy) { const f = document.createElement('span'); f.className = 'fill'; f.style.width = `${Math.round(sp.k * 100)}%`; b.append(f); }
      b.addEventListener('click', () => this.onSearchSpot(sp.id));
      grid.append(b);
    }
    const go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.textContent = 'Done: let the car through';
    go.addEventListener('click', () => this.onSearchDone());
    grid.append(go);
    this.carSearch.replaceChildren(title, grid);
  }

  /** The traveller info panel on the right (passport, then an items window under it); null hides it. */
  showPerson(html: string | null, items = '') {
    if (this.person.hidden !== (html === null)) this.person.hidden = this.personDim.hidden = html === null; // the world darkens behind an open passport
    if (html !== null && html !== this.lastPerson) { this.personBody.innerHTML = html; this.lastPerson = html; }
    if (html !== null && items !== this.lastItems) { this.personItems.innerHTML = items; this.lastItems = items; }
  }

  /**
   * Show the current funds. `delta` > 0 flashes the counter green for a moment, < 0 flashes it red
   * (shorter); 0 just sets the number.
   */
  setFunds(funds: number, delta = 0) {
    this.fundsVal.textContent = formatMoney(funds);
    this.fundsEl.classList.toggle('debt', funds < 0);
    if (!delta) return;
    const el = this.fundsEl;
    el.classList.remove('gain', 'loss');
    void el.offsetWidth; // restart the flash animation if one is already running
    el.classList.add(delta > 0 ? 'gain' : 'loss');
  }

  /** Show the mission objectives under the funds counter; no lines hides the item. */
  setMission(lines: string[]) {
    this.missionEl.hidden = !lines.length;
    this.missionLines.replaceChildren(...lines.map(l => { const d = document.createElement('div'); d.textContent = l; return d; }));
    this.orders.setMissions(lines);
  }

  toast(msg: string, ms = 3200) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  /** `soldier`: weapon and stance of the selected armed units (null hides the soldier tools). */
  render(units: Unit[], view: View, soldier: SoldierState | null = null) {
    const sel = units.filter(u => u.selected);
    let html: string;
    if (!sel.length) html = 'No units selected';
    else {
      const c: Record<string, number> = {};
      sel.forEach(u => (c[u.type] = (c[u.type] || 0) + 1));
      const parts = Object.entries(c).map(([k, n]) => `${n} ${TYPES[k as keyof typeof TYPES].name}${n > 1 ? 's' : ''}`);
      html = `<b>${sel.length} selected</b><br>${parts.join(', ')}`;
      const vs = sel.filter(isVehicle);
      if (vs.length === 1) {
        const v = vs[0], t = TYPES[v.type];
        html += !v.crew.length ? '<br><span class="warn">Empty: needs a driver</span>'
          : `<br>Crew ${v.crew.length}/${t.seats} · ${v.engine === 'starting' ? 'starting…' : v.engine === 'running' ? 'engine on' : 'engine off'}`;
      } else if (vs.length > 1) {
        const empty = vs.filter(v => !v.crew.length).length;
        if (empty) html += `<br><span class="warn">${empty} without a driver</span>`;
      }
    }
    const canExit = sel.some(u => isVehicle(u) && u.crew.length > 0);
    const armed = soldier !== null;
    if (this.exitBtn.hidden === canExit) this.exitBtn.hidden = !canExit;
    if (this.soldierGroup.hidden === armed) this.soldierGroup.hidden = !armed;
    if (this.ctxBar.hidden === (canExit || armed)) this.ctxBar.hidden = !(canExit || armed);
    if (soldier) {
      const state = `${soldier.ready ? 'ready' : 'slung'}|${soldier.weaponName}`;
      if (this.readyBtn.dataset.state !== state) {
        this.readyBtn.dataset.state = state;
        this.readyBtn.innerHTML = soldier.ready ? `<span class="ic">⤒</span>${soldier.weaponName} out` : '<span class="ic">⤓</span>Stowed';
        this.readyBtn.classList.toggle('active', soldier.ready);
        this.readyBtn.setAttribute('aria-pressed', String(soldier.ready));
      }
      if (this.forceBtn.dataset.state !== soldier.force) {
        this.forceBtn.dataset.state = soldier.force;
        const non = soldier.force === 'nonLethal';
        this.forceBtn.innerHTML = non ? '<span class="ic">◍</span>Non-lethal' : soldier.force === 'mixed' ? '<span class="ic">✛</span>Mixed' : '<span class="ic">✛</span>Lethal';
        this.forceBtn.classList.toggle('nonlethal', non);
        this.forceBtn.setAttribute('aria-pressed', String(non));
      }
      for (const [id, b] of this.stanceBtns) {
        const on = soldier.stance === id;
        if (b.classList.contains('active') !== on) { b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
      }
    }
    if (html !== this.lastInfo) { this.info.innerHTML = html; this.lastInfo = html; }

    const m = this.mctx, w = this.mini.width, h = this.mini.height, sx = w / WORLD_W, sy = h / WORLD_H;
    m.drawImage(this.terrain, 0, 0, w, h);
    for (const u of units) {
      if (!onMap(u)) continue;
      m.fillStyle = u.selected ? '#7dff6a' : isControllable(u) ? '#e8e8a0' : u.role === 'citizen' ? 'rgba(200,180,150,.7)' : u.role === 'enemy' ? '#ff5a4a' : '#9fc4ff';
      m.fillRect(u.x * sx - 1.5, u.y * sy - 1.5, 3, 3);
    }
    m.strokeStyle = '#fff'; m.lineWidth = 1;
    m.strokeRect(view.x * sx + .5, view.y * sy + .5, (view.vw / view.zoom) * sx, (view.vh / view.zoom) * sy);
  }
}
