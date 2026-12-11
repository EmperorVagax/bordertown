import Phaser from 'phaser';
import { isVehicle, isControllable, onMap, type Unit } from '../sim/units';
import type { View } from './view';
import { tapDeselects, holdAction, SELECT_HOLD } from './tapRules';
import type { Hud } from '../ui/hud';
import { isDoubleTap } from '../sim/stamina';
import { canAttack, type Combat } from '../combat/combat';

/** Facing drag: hold this long (s) on the ground before dragging; drags shorter than minDrag (css px) are plain moves. */
export const FACING = { holdTime: 0.35, minDrag: 18 };

export interface Box { sx: number; sy: number; cx: number; cy: number }
interface Touch { x: number; y: number; sx: number; sy: number }

/**
 * Touch (primary):
 *   normal mode: tap unit = select it; tap ground = move selection; one-finger drag = pan;
 *     with soldiers selected, tap a vehicle = they get in; with armed units selected, tap an enemy = attack
 *   long press (finger held still): on your own unit, or with nobody on foot selected = select mode;
 *     with units selected on open ground = facing drag (see FACING)
 *   select mode: tap unit = toggle; one-finger drag = box (adds); tap empty ground = done (back to normal mode)
 *   two fingers: pinch zoom + pan (any mode)
 * Mouse (secondary): left click/drag = select/box, right click = move (on a vehicle: get in, on an enemy: attack),
 *   E = get out, R = weapon out / slung, T = next stance, F = lethal / non-lethal, C = cleanup crew, wheel = zoom, middle-drag / WASD / arrows = pan.
 * Placing (cleanup crew): the next tap / left click picks the spot; right click or Esc cancels.
 */
export class Controls {
  box: Box | null = null;
  /** Picking a spot on the map (the cleanup crew): the next tap or left click goes here instead of to units. */
  placing: ((wx: number, wy: number) => void) | null = null;
  onCancelPlacing = () => {};
  /** The mouse pointer in world px (desktop), for previews; null when not over the map. */
  hover: { x: number; y: number } | null = null;
  private touches = new Map<number, Touch>();
  private multi = false;       // two+ fingers down
  private ignoreUntilUp = false; // after a pinch, ignore the remaining finger
  private dragging = false;
  private lastPinch = { dist: 1, mx: 0, my: 0 };
  private mouseLeft: { sx: number; sy: number; shift: boolean } | null = null;
  private mousePan: { x: number; y: number } | null = null;
  private keys = new Set<string>();
  private dpr: number;
  /** A tap or click that did not land on a fixture (traveller, car, cell, booth, ...): whatever was
   *  being looked at (info panel, radial menu) is let go. */
  onTapAway = () => {};
  /** Move the selection to world (x, y) and face `angle` there (a hold-and-drag on the ground). */
  onFace = (_wx: number, _wy: number, _angle: number) => {};
  /** Double tap / double right click on a move target: the selection sprints there. */
  onSprint = (_wx: number, _wy: number) => {};
  private lastMove: { t: number; x: number; y: number } | null = null; // the last plain move order, screen px
  /** A facing drag in progress, screen px: from where it was pressed to where the pointer is now. */
  facing: Box | null = null;
  private holdT = 0;                    // s the single finger has been held still on the ground
  private longPressed = false;          // this finger's long press opened select mode: its release is not a tap
  private rightDown: { sx: number; sy: number } | null = null; // right mouse pressed on the ground with units selected

  constructor(
    scene: Phaser.Scene, private view: View, private units: Unit[], private hud: Hud,
    private onMove: (wx: number, wy: number) => void, dpr: number,
    private onBoard: (vehicle: Unit) => void = () => {}, private onExit: () => void = () => {},
    private combat: Combat | null = null, private onAttack: (target: Unit) => void = () => {},
    private onStop: () => void = () => {},
    /** A tappable fixture (barrier, booth) under world point (x, y) within `pad` px, or null. */
    private pickFixture: (x: number, y: number, pad: number) => string | null = () => null,
    private onFixture: (name: string) => void = () => {},
    private onReady: () => void = () => {}, private onCycleStance: () => void = () => {}, private onForce: () => void = () => {},
  ) {
    this.dpr = dpr;
    const input = scene.input;
    input.addPointer(2);
    input.mouse?.disableContextMenu();
    input.on('pointerdown', this.down, this);
    input.on('pointermove', this.move, this);
    input.on('pointerup', this.up, this);
    input.on('pointerupoutside', this.up, this);
    input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      this.view.zoomAnchored(this.view.zoom * Math.exp(-dy * 0.0012), p.x, p.y);
    });

    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); this.selectAll(); return; }
      if (k === 'escape') { if (this.placing) this.onCancelPlacing(); else this.clear(); }
      if (k === 'x') this.stop();
      if (k === 'e') this.onExit();
      if (k === 'r') this.onReady();
      if (k === 't') this.onCycleStance();
      if (k === 'f') this.onForce();
      if (k === 'g') this.onFixture('barrier');
      if (k === 'b') this.onFixture('booth');
      if (k === 'c' && !e.ctrlKey && !e.metaKey) this.hud.onCleanup();
      this.keys.add(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
    hud.onAll = () => this.selectAll();
    hud.onClear = () => this.clear();
    hud.onStop = () => this.stop();
    hud.onExit = () => this.onExit();
    hud.onReady = () => this.onReady();
    hud.onMinimap = (wx, wy) => this.view.centerOn(wx, wy);
  }

  selectAll() { this.units.forEach(u => (u.selected = onMap(u) && isControllable(u) && !u.busy)); }
  clear() { this.units.forEach(u => (u.selected = false)); }
  stop() { this.onStop(); this.units.forEach(u => { if (u.selected) u.path = []; }); }
  get selected() { return this.units.filter(u => u.selected); }
  /** Soldiers on foot are selected and `v` is a vehicle they could get into. */
  private wantsBoard(v: Unit | null): boolean {
    return !!v && isVehicle(v) && !v.selected && this.selected.some(u => !isVehicle(u) && onMap(u));
  }

  update(dt: number) {
    // touch: a finger held still on open ground, with units selected, starts a facing drag
    // or, on your own unit / with nobody on foot selected, a slightly longer hold opens select mode
    if (this.touches.size === 1 && !this.multi && !this.dragging && !this.ignoreUntilUp && !this.facing && !this.hud.selectMode && !this.placing) {
      const t = [...this.touches.values()][0];
      this.holdT += dt;
      if (this.holdT >= FACING.holdTime) {
        const act = this.holdActionAt(t.sx, t.sy);
        if (act === 'face') this.facing = { sx: t.sx, sy: t.sy, cx: t.x, cy: t.y };
        else if (act === 'select' && this.holdT >= SELECT_HOLD) this.startLongPressSelect(t.sx, t.sy);
      }
    }
    const sp = (520 * dt * this.view.zoom) / this.dpr; // device px/frame
    const k = this.keys;
    let dx = 0, dy = 0;
    if (k.has('w') || k.has('arrowup')) dy += sp;
    if (k.has('s') || k.has('arrowdown')) dy -= sp;
    if (k.has('a') || k.has('arrowleft')) dx += sp;
    if (k.has('d') || k.has('arrowright')) dx -= sp;
    if (dx || dy) this.view.panBy(dx, dy);
  }

  private pickUnit(px: number, py: number, touch: boolean): Unit | null {
    const w = this.view.toWorld(px, py);
    const pad = ((touch ? 18 : 8) * this.dpr) / this.view.zoom;
    let best: Unit | null = null, bd = Infinity;
    for (const u of this.units) {
      if (!onMap(u) || !isControllable(u) || u.busy) continue; // townsfolk can't be picked: a tap on them is a tap on the ground
      const d = Math.hypot(u.x - w.x, u.y - w.y);
      if (d <= u.r + pad && d < bd) { best = u; bd = d; }
    }
    return best;
  }

  /** An enemy under the pointer that some selected unit could attack. */
  private pickEnemy(px: number, py: number, touch: boolean): Unit | null {
    const c = this.combat;
    if (!c) return null;
    const sel = this.selected;
    const w = this.view.toWorld(px, py);
    const pad = ((touch ? 18 : 8) * this.dpr) / this.view.zoom;
    let best: Unit | null = null, bd = Infinity;
    for (const u of this.units) {
      if (!sel.some(s => canAttack(c, s, u))) continue;
      const d = Math.hypot(u.x - w.x, u.y - w.y);
      if (d <= u.r + pad && d < bd) { best = u; bd = d; }
    }
    return best;
  }

  private fixtureAt(px: number, py: number, touch: boolean): string | null {
    const w = this.view.toWorld(px, py);
    return this.pickFixture(w.x, w.y, ((touch ? 12 : 4) * this.dpr) / this.view.zoom);
  }

  private applyBox(b: Box, additive: boolean) {
    const x0 = Math.min(b.sx, b.cx), x1 = Math.max(b.sx, b.cx), y0 = Math.min(b.sy, b.cy), y1 = Math.max(b.sy, b.cy);
    if (!additive) this.clear();
    for (const u of this.units) {
      if (!onMap(u) || !isControllable(u) || u.busy) continue;
      const s = this.view.toScreen(u.x, u.y);
      if (s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1) u.selected = true;
    }
  }

  private pinchState() {
    const [a, b] = [...this.touches.values()];
    return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }

  private down(p: Phaser.Input.Pointer) {
    if (p.wasTouch) {
      this.touches.set(p.id, { x: p.x, y: p.y, sx: p.x, sy: p.y });
      if (this.touches.size >= 2) {
        this.multi = true; this.box = null; this.dragging = false;
        this.lastPinch = this.pinchState();
      } else { this.dragging = false; this.holdT = 0; this.longPressed = false; }
      if (this.touches.size >= 2) this.facing = null;
      return;
    }
    const btn = (p.event as MouseEvent).button;
    if (btn === 2 && this.placing) { this.onCancelPlacing(); return; } // right click: never mind
    if (btn === 0) this.mouseLeft = { sx: p.x, sy: p.y, shift: (p.event as MouseEvent).shiftKey };
    else if (btn === 1) this.mousePan = { x: p.x, y: p.y };
    else if (btn === 2) {
      const enemy = this.pickEnemy(p.x, p.y, false);
      if (enemy) { this.lastMove = null; this.onAttack(enemy); return; }
      const hit = this.pickUnit(p.x, p.y, false);
      if (this.wantsBoard(hit)) { this.onBoard(hit!); return; }
      if (this.selected.length) this.rightDown = { sx: p.x, sy: p.y }; // a move on release; dragged first, a facing move
    }
  }

  private move(p: Phaser.Input.Pointer) {
    if (p.wasTouch) {
      const t = this.touches.get(p.id);
      if (!t) return;
      const px = t.x, py = t.y;
      t.x = p.x; t.y = p.y;
      if (this.multi && this.touches.size >= 2) {
        const s = this.pinchState();
        this.view.zoomAnchored(this.view.zoom * (s.dist / this.lastPinch.dist), this.lastPinch.mx, this.lastPinch.my, s.mx, s.my);
        this.lastPinch = s;
        return;
      }
      if (this.ignoreUntilUp || this.touches.size !== 1) return;
      if (this.facing) { this.facing.cx = t.x; this.facing.cy = t.y; return; } // aiming the facing arrow, not panning
      const slop = 10 * this.dpr;
      if (!this.dragging && Math.hypot(t.x - t.sx, t.y - t.sy) > slop) this.dragging = true;
      if (this.dragging) {
        if (this.hud.selectMode) this.box = { sx: t.sx, sy: t.sy, cx: t.x, cy: t.y };
        else this.view.panBy(t.x - px, t.y - py);
      }
      return;
    }
    this.hover = this.view.toWorld(p.x, p.y);
    if (this.rightDown) {
      if (!this.facing && Math.hypot(p.x - this.rightDown.sx, p.y - this.rightDown.sy) > 6 * this.dpr)
        this.facing = { sx: this.rightDown.sx, sy: this.rightDown.sy, cx: p.x, cy: p.y };
      if (this.facing) { this.facing.cx = p.x; this.facing.cy = p.y; }
    }
    if (this.mousePan) {
      this.view.panBy(p.x - this.mousePan.x, p.y - this.mousePan.y);
      this.mousePan = { x: p.x, y: p.y };
    }
    if (this.mouseLeft && Math.hypot(p.x - this.mouseLeft.sx, p.y - this.mouseLeft.sy) > 5 * this.dpr)
      this.box = { sx: this.mouseLeft.sx, sy: this.mouseLeft.sy, cx: p.x, cy: p.y };
  }

  private up(p: Phaser.Input.Pointer) {
    if (p.wasTouch) {
      const t = this.touches.get(p.id);
      this.touches.delete(p.id);
      if (this.multi) {
        if (this.touches.size < 2) this.ignoreUntilUp = true;
        if (this.touches.size === 0) { this.multi = false; this.ignoreUntilUp = false; this.dragging = false; this.box = null; }
        else if (this.touches.size >= 2) this.lastPinch = this.pinchState();
        return;
      }
      if (!t || this.ignoreUntilUp) { this.ignoreUntilUp = false; this.facing = null; return; }
      if (this.facing) { this.finishFacing(); return; }
      const held = this.longPressed; this.longPressed = false;
      if (this.dragging) {
        if (this.box) this.applyBox(this.box, true);
        this.box = null; this.dragging = false;
      } else if (!held) this.tap(p.x, p.y); // lifting the finger after a long press is not a tap
      return;
    }
    const btn = (p.event as MouseEvent).button;
    if (btn === 1) { this.mousePan = null; return; }
    if (btn === 2) {
      const r = this.rightDown; this.rightDown = null;
      if (this.facing) { this.finishFacing(); return; }
      if (r && this.selected.length) this.moveOrder(r.sx, r.sy);
      return;
    }
    if (btn !== 0 || !this.mouseLeft) return;
    const l = this.mouseLeft; this.mouseLeft = null;
    if (this.box) { this.applyBox(this.box, l.shift); this.box = null; return; }
    if (this.placing) { const w = this.view.toWorld(l.sx, l.sy); this.placing(w.x, w.y); return; }
    const hit = this.pickUnit(l.sx, l.sy, false);
    const fx = hit ? null : this.fixtureAt(l.sx, l.sy, false);
    if (fx) { this.onFixture(fx); return; } // clicking the barrier or booth works it, and keeps the selection
    this.onTapAway();
    if (!l.shift) this.clear();
    if (hit) hit.selected = l.shift ? !hit.selected : true;
  }

  /** What a finger held still at (px, py) does: open select mode, start a facing drag, or nothing. */
  private holdActionAt(px: number, py: number) {
    const w = this.view.toWorld(px, py);
    return holdAction({
      onOwnUnit: !!this.pickUnit(px, py, true),
      onOther: !!(this.pickEnemy(px, py, true) || this.fixtureAt(px, py, true)),
      canMoveSelection: this.selected.some(u => onMap(u) && !isVehicle(u)),
      groundOpen: !tapDeselects(w.x, w.y),
    });
  }

  /** A long press opened select mode: the unit under the finger joins; dragging on now draws a box. */
  private startLongPressSelect(px: number, py: number) {
    const hit = this.pickUnit(px, py, true);
    if (hit) hit.selected = true;
    this.longPressed = true;
    this.hud.setSelectMode(true);
    navigator.vibrate?.(25);
  }

  /** A plain move order at screen (px, py); the second one on the same spot in quick succession is a sprint. */
  private moveOrder(px: number, py: number) {
    const w = this.view.toWorld(px, py), now = performance.now();
    if (isDoubleTap(this.lastMove, now, px, py, this.dpr)) { this.lastMove = null; this.onSprint(w.x, w.y); }
    else { this.lastMove = { t: now, x: px, y: py }; this.onMove(w.x, w.y); }
  }

  /** Release a facing drag: move there facing the drag; too short a drag is a plain move. */
  private finishFacing() {
    const f = this.facing!; this.facing = null;
    const a = this.view.toWorld(f.sx, f.sy), b = this.view.toWorld(f.cx, f.cy);
    if (Math.hypot(f.cx - f.sx, f.cy - f.sy) < FACING.minDrag * this.dpr) this.moveOrder(f.sx, f.sy);
    else this.onFace(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x));
  }

  private tap(px: number, py: number) {
    if (this.placing) { const w = this.view.toWorld(px, py); this.placing(w.x, w.y); return; }
    if (!this.tapOn(px, py)) this.onTapAway();
  }

  /** Handle a tap; true when it landed on a fixture (which then has the player's attention). */
  private tapOn(px: number, py: number): boolean {
    const hit = this.pickUnit(px, py, true);
    if (this.hud.selectMode) {
      if (hit) hit.selected = !hit.selected;
      else this.hud.setSelectMode(false); // tapping empty ground: done selecting
      return false;
    }
    if (this.wantsBoard(hit)) { this.onBoard(hit!); return false; }
    const enemy = hit ? null : this.pickEnemy(px, py, true); // an enemy your selection can attack wins over looking at them
    if (enemy) { this.onAttack(enemy); return false; }
    const fx = hit ? null : this.fixtureAt(px, py, true);
    if (fx) { this.onFixture(fx); return true; }
    if (hit) {
      const only = this.selected.length === 1 && hit.selected;
      this.clear();
      if (!only) hit.selected = true;
      return false;
    }
    if (this.selected.length) {
      const w = this.view.toWorld(px, py);
      // open ground is a move order; a building, wall, tree or rock is nowhere to go: let them go instead
      if (tapDeselects(w.x, w.y)) this.clear(); else this.moveOrder(px, py);
    }
    return false;
  }
}
