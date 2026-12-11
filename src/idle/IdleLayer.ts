import Phaser from 'phaser';
import type { Unit } from '../sim/units';
import { idleRun, type Idle } from './idle';
import type { SmokePose } from './anims';

/** Cigarette and tobacco smoke look. */
const CIG = {
  paper: 0xf2eee2, filter: 0xc98a4a,
  ember: 0xff6a1e, emberDim: 0x8a2a10, halo: 0xffa040,
  smoke: 0xdedede,
  /** sprite-local world px (x forward, y to the unit's right): hand down by the hip, and at the mouth */
  low: { x: 3.5, y: 7.2, angle: 0.5 },
  mouth: { x: 6.2, y: 1.4, angle: 0.15 },
  length: 3.6,
};

interface Puff { x: number; y: number; vx: number; vy: number; t: number; life: number; r0: number; a0: number }
const MAX_PUFFS = 160;

/** Draws what idle units are doing: a lit cigarette in hand and the smoke drifting off it. */
export class IdleLayer {
  private g: Phaser.GameObjects.Graphics;
  private puffs: Puff[] = [];

  constructor(scene: Phaser.Scene, private idle: Idle) {
    this.g = scene.add.graphics().setDepth(3); // over the units, under the HUD overlays
  }

  get puffCount() { return this.puffs.length; }

  /** Call after the unit sprites are placed; `rotOf` gives each sprite's drawn rotation. */
  update(units: Unit[], dt: number, rotOf: (u: Unit) => number) {
    const g = this.g; g.clear();
    for (const p of this.puffs) {
      p.t += dt; const drag = Math.max(0, 1 - 1.5 * dt);
      p.vx *= drag; p.vy = p.vy * drag - 5 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    this.puffs = this.puffs.filter(p => p.t < p.life);
    for (const u of units) {
      const run = idleRun(this.idle, u.id);
      if (!run?.def.smoke || u.vehicle !== null) continue;
      this.drawCigarette(g, u, rotOf(u), run.def.smoke(run.t, run.dur), dt);
    }
    for (const p of this.puffs) {
      const k = p.t / p.life;
      g.fillStyle(CIG.smoke, p.a0 * (1 - k) * Math.min(1, p.t * 8)).fillCircle(p.x, p.y, p.r0 * (1 + k * 2.6));
    }
  }

  private emit(x: number, y: number, n: number, sp: number, dir: number, r0: number, a0: number, life: number) {
    for (let i = 0; i < n && this.puffs.length < MAX_PUFFS; i++) {
      const a = dir + (Math.random() - 0.5) * 0.9, v = sp * (0.6 + Math.random() * 0.7);
      this.puffs.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, t: 0,
        life: life * (0.75 + Math.random() * 0.5), r0: r0 * (0.7 + Math.random() * 0.6), a0 });
    }
  }

  private drawCigarette(g: Phaser.GameObjects.Graphics, u: Unit, rot: number, p: SmokePose, dt: number) {
    if (p.alpha <= 0) return;
    const c = Math.cos(rot), s = Math.sin(rot);
    const lx = CIG.low.x + (CIG.mouth.x - CIG.low.x) * p.hand;
    const ly = CIG.low.y + (CIG.mouth.y - CIG.low.y) * p.hand;
    const ang = rot + CIG.low.angle + (CIG.mouth.angle - CIG.low.angle) * p.hand;
    const bx = u.x + c * lx - s * ly, by = u.y + s * lx + c * ly;          // filter end, in the fingers / lips
    const tx = bx + Math.cos(ang) * CIG.length, ty = by + Math.sin(ang) * CIG.length; // lit tip
    g.lineStyle(1.3, 0x000000, 0.25 * p.alpha).lineBetween(bx + 1, by + 1.5, tx + 1, ty + 1.5); // shadow
    g.lineStyle(1.2, CIG.paper, p.alpha).lineBetween(bx, by, tx, ty);
    g.lineStyle(1.2, CIG.filter, p.alpha).lineBetween(bx, by, bx + Math.cos(ang) * 1.1, by + Math.sin(ang) * 1.1);
    g.fillStyle(CIG.halo, 0.25 * p.glow * p.alpha).fillCircle(tx, ty, 1.6 + 1.6 * p.glow);
    g.fillStyle(p.glow > 0.5 ? CIG.ember : CIG.emberDim, p.alpha).fillCircle(tx, ty, 0.7 + 0.35 * p.glow);
    // a thin wisp curls off the tip; a breath of smoke comes out of the mouth after each drag
    if (Math.random() < dt * 3 * p.alpha) this.emit(tx, ty, 1, 4, -Math.PI / 2, 0.8, 0.3, 1.6);
    if (p.exhale > 0 && Math.random() < dt * 14 * p.exhale) {
      const mx = u.x + c * (CIG.mouth.x - 0.5) - s * 0.2, my = u.y + s * (CIG.mouth.x - 0.5) + c * 0.2;
      this.emit(mx, my, 1, 10 + 8 * p.exhale, rot, 1.1, 0.42, 1.5);
    }
  }
}
