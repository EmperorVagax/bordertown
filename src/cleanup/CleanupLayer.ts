import Phaser from 'phaser';
import type { Unit } from '../sim/units';
import type { Pt } from '../sim/pathfinding';
import { type Cleanup, type CrewJob } from './cleanup';
import { VAN } from './van';

const LOOK = {
  area: 0xf0e6c8,          // the dashed ring round the area being cleaned
  door: 0x2a2c30, doorEdge: 0x0e0f11, hold: 0x060607,
  handle: 0x7a5a36, bristle: 0xc9a85a, bristleDark: 0x8f7436,
  grip: 0x1c1d21,
  dust: 0xcdbb92,
};

interface Puff { x: number; y: number; vx: number; vy: number; t: number; life: number; r0: number }
const MAX_PUFFS = 120;

/** Van-frame offset (forward, right) to world. */
const vanPt = (v: Unit, fwd: number, right: number): Pt => {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  return { x: v.x + c * fwd - s * right, y: v.y + s * fwd + c * right };
};

/** A dashed circle. */
function dashedCircle(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, dash: number) {
  const n = Math.max(12, Math.round((2 * Math.PI * r) / dash));
  for (let i = 0; i < n; i += 2) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    g.beginPath(); g.arc(x, y, r, a0, a1); g.strokePath();
  }
}

/**
 * Draws the cleanup crew's work: the area they are clearing, the van's rear doors swinging open,
 * hands on the body being dragged, and the broom (with a little dust) while they sweep. The units
 * themselves (van, crew, bodies) are ordinary sprites.
 */
export class CleanupLayer {
  private g: Phaser.GameObjects.Graphics;
  private puffs: Puff[] = [];
  private clock = 0;

  constructor(scene: Phaser.Scene, private cleanup: Cleanup) {
    this.g = scene.add.graphics().setDepth(3); // over the units, under the HUD overlays
  }

  /** `preview`: where the crew would be sent (the pointer, while picking a spot), or null. `css`: world px per CSS px. */
  update(units: Unit[], dt: number, css: number, preview: Pt | null) {
    const g = this.g; g.clear();
    this.clock += dt;
    const byId = new Map(units.map(u => [u.id, u]));
    const r = this.cleanup.opts.sight; // what they see from the spot at first (they search on from there)
    if (preview) {
      g.fillStyle(LOOK.area, 0.08).fillCircle(preview.x, preview.y, r);
      g.lineStyle(2 * css, LOOK.area, 0.85); dashedCircle(g, preview.x, preview.y, r, 10 * css);
      g.fillStyle(LOOK.area, 0.9).fillCircle(preview.x, preview.y, 2.5 * css);
    }
    for (const job of this.cleanup.jobs) {
      if (job.phase !== 'leaving') {
        g.lineStyle(1.5 * css, LOOK.area, 0.35 + 0.15 * Math.sin(this.clock * 3)); dashedCircle(g, job.spot.x, job.spot.y, r, 10 * css);
      }
      const van = byId.get(job.vanId);
      if (van) {
        this.drawDoors(g, van, job);
        for (const side of ['left', 'right'] as const)   // a side door slides open while a body goes in there
          if (job.workers.some(w => w.dock === side && (w.task === 'carry' || w.task === 'load'))) this.drawSideDoor(g, van, side);
      }
      for (const w of job.workers) {
        const u = byId.get(w.id);
        if (!u || u.vehicle !== null) continue;
        if ((w.task === 'carry' || w.task === 'load') && w.body !== null) {
          const b = byId.get(w.body);
          if (b) this.drawGrip(g, u, b);
        }
        if (w.task === 'sweep' && w.patch) this.drawBroom(g, u, w.patch.t, dt);
      }
    }
    for (const p of this.puffs) {
      p.t += dt; const drag = Math.max(0, 1 - 2.2 * dt);
      p.vx *= drag; p.vy *= drag; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    this.puffs = this.puffs.filter(p => p.t < p.life);
    for (const p of this.puffs) { const k = p.t / p.life; g.fillStyle(LOOK.dust, 0.5 * (1 - k)).fillCircle(p.x, p.y, p.r0 * (1 + k * 1.8)); }
  }

  get puffCount() { return this.puffs.length; }

  /** The two rear doors, hinged at the back corners, swinging out to the sides as `job.doors` goes 0 -> 1. */
  private drawDoors(g: Phaser.GameObjects.Graphics, van: Unit, job: CrewJob) {
    const k = job.doors;
    if (k <= 0 || van.vehicle !== null) return;
    const L = VAN.length / 2, half = VAN.width / 2 - 1.5;
    // the dark load space behind the open doors
    const hold = [vanPt(van, -L + 1, -half + 1), vanPt(van, -L + 8, -half + 1), vanPt(van, -L + 8, half - 1), vanPt(van, -L + 1, half - 1)];
    g.fillStyle(LOOK.hold, 0.9 * k).fillPoints(hold, true);
    for (const side of [-1, 1]) {
      const hinge = vanPt(van, -L, side * half);
      // shut: across the back toward the middle; open: swung ~100 degrees out past the van's side
      const shut = van.heading + (side < 0 ? Math.PI / 2 : -Math.PI / 2);
      const a = shut - side * 1.75 * k; // through straight back and a little further out
      const len = half;
      const tip = { x: hinge.x + Math.cos(a) * len, y: hinge.y + Math.sin(a) * len };
      g.lineStyle(3.2, LOOK.doorEdge, 1).lineBetween(hinge.x, hinge.y, tip.x, tip.y);
      g.lineStyle(2, LOOK.door, 1).lineBetween(hinge.x, hinge.y, tip.x, tip.y);
    }
  }

  /** A side door slid back along the cargo box, showing the dark inside. */
  private drawSideDoor(g: Phaser.GameObjects.Graphics, van: Unit, side: 'left' | 'right') {
    if (van.vehicle !== null) return;
    const k = side === 'left' ? -1 : 1, edge = VAN.width / 2;
    const hole = [vanPt(van, -12, k * (edge - 0.5)), vanPt(van, 0, k * (edge - 0.5)), vanPt(van, 0, k * (edge - 4)), vanPt(van, -12, k * (edge - 4))];
    g.fillStyle(LOOK.hold, 0.95).fillPoints(hole, true);
    const a = vanPt(van, -22, k * (edge + 1.2)), b = vanPt(van, -10, k * (edge + 1.2)); // the door, slid back outside the box
    g.lineStyle(3, LOOK.doorEdge, 1).lineBetween(a.x, a.y, b.x, b.y);
    g.lineStyle(1.8, LOOK.door, 1).lineBetween(a.x, a.y, b.x, b.y);
  }

  /** Two arms from the worker's shoulders to the shoulders of the body they are dragging. */
  private drawGrip(g: Phaser.GameObjects.Graphics, u: Unit, body: Unit) {
    const c = Math.cos(u.heading), s = Math.sin(u.heading);
    const bx = body.x + c * 7, by = body.y + s * 7; // the body's shoulders face the worker
    g.lineStyle(2, LOOK.grip, 1);
    for (const side of [-1, 1]) {
      const sx = u.x - s * side * 5 - c * 2, sy = u.y + c * side * 5 - s * 2;
      g.lineBetween(sx, sy, bx - s * side * 3, by + c * side * 3);
    }
  }

  /** A push broom swept side to side in front of the worker, kicking up a little dust. */
  private drawBroom(g: Phaser.GameObjects.Graphics, u: Unit, t: number, dt: number) {
    const swing = Math.sin(t * 7) * 0.55, a = u.heading + swing;
    const hx = u.x + Math.cos(u.heading) * 4, hy = u.y + Math.sin(u.heading) * 4;          // hands
    const ex = hx + Math.cos(a) * 12, ey = hy + Math.sin(a) * 12;                          // broom head
    const px = -Math.sin(a), py = Math.cos(a);
    g.lineStyle(1.6, 0x000000, 0.25).lineBetween(hx + 1, hy + 1.5, ex + 1, ey + 1.5);
    g.lineStyle(1.4, LOOK.handle, 1).lineBetween(hx, hy, ex, ey);
    g.lineStyle(3.6, LOOK.bristleDark, 1).lineBetween(ex - px * 5, ey - py * 5, ex + px * 5, ey + py * 5);
    g.lineStyle(2, LOOK.bristle, 1).lineBetween(ex - px * 4.6 + Math.cos(a), ey - py * 4.6 + Math.sin(a), ex + px * 4.6 + Math.cos(a), ey + py * 4.6 + Math.sin(a));
    if (this.puffs.length < MAX_PUFFS && Math.random() < dt * 10) {
      const dir = a + (Math.cos(t * 7) > 0 ? 1 : -1) * 1.2, sp = 6 + Math.random() * 10;
      this.puffs.push({ x: ex, y: ey, vx: Math.cos(dir) * sp, vy: Math.sin(dir) * sp, t: 0, life: 0.5 + Math.random() * 0.4, r0: 0.8 + Math.random() * 0.8 });
    }
  }
}
