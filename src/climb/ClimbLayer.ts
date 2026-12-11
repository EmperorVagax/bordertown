import Phaser from 'phaser';
import type { Unit } from '../sim/units';
import { WALL_TOP, FOOT_Y, LAND_Y, type Climbers } from '../sim/climbers';

const LOOK = { rail: 0x8a6a3e, rung: 0xb08a52, rope: 0xd8c9a0, hook: 0x3a3d40 };

/** Draws the ladders and ropes of the wall-climbing events: carried, then set against the wall. */
export class ClimbLayer {
  private g: Phaser.GameObjects.Graphics;
  private clock = 0;

  constructor(scene: Phaser.Scene, private climbers: Climbers) {
    this.g = scene.add.graphics().setDepth(1.9); // over the wall, under the people
  }

  update(units: Unit[], dt: number) {
    const g = this.g; g.clear();
    this.clock += dt;
    const byId = new Map(units.map(u => [u.id, u]));
    for (const grp of this.climbers.groups) {
      if (grp.event.tool === 'ladder') {
        if (grp.placed) this.ladder(g, grp.x, FOOT_Y - 6, WALL_TOP + 8);
        else {
          const c = byId.get(grp.carrierId);
          if (c) this.carried(g, c);
        }
      } else if (grp.placed) this.rope(g, grp.x);
      else {
        const c = byId.get(grp.carrierId);
        if (c) g.lineStyle(1.5, LOOK.rope, 1).strokeCircle(c.x + 5, c.y - 3, 3); // coiled over the shoulder
      }
    }
  }

  /** A ladder lying along y from y0 (foot) to y1 (top). */
  private ladder(g: Phaser.GameObjects.Graphics, x: number, y0: number, y1: number) {
    g.lineStyle(2, LOOK.rail, 1).lineBetween(x - 5, y0, x - 5, y1).lineBetween(x + 5, y0, x + 5, y1);
    g.lineStyle(1.5, LOOK.rung, 1);
    for (let y = y1 + 3; y < y0; y += 5) g.lineBetween(x - 5, y, x + 5, y);
  }

  /** A ladder carried along the runner's heading. */
  private carried(g: Phaser.GameObjects.Graphics, u: Unit) {
    const c = Math.cos(u.heading), s = Math.sin(u.heading), n = 13;
    const ax = u.x - c * n, ay = u.y - s * n, bx = u.x + c * n, by = u.y + s * n, px = -s * 3, py = c * 3;
    g.lineStyle(2, LOOK.rail, 1).lineBetween(ax + px, ay + py, bx + px, by + py).lineBetween(ax - px, ay - py, bx - px, by - py);
    g.lineStyle(1.5, LOOK.rung, 1);
    for (let i = -3; i <= 3; i++) g.lineBetween(u.x + c * i * 3.5 + px, u.y + s * i * 3.5 + py, u.x + c * i * 3.5 - px, u.y + s * i * 3.5 - py);
  }

  /** A rope hooked over the wall top, hanging down both faces. */
  private rope(g: Phaser.GameObjects.Graphics, x: number) {
    const sway = Math.sin(this.clock * 2) * 0.8;
    g.fillStyle(LOOK.hook, 1).fillRect(x - 3, WALL_TOP + 4, 6, 3);
    g.lineStyle(1.8, LOOK.rope, 1).lineBetween(x, WALL_TOP + 5, x + sway, FOOT_Y + 4).lineBetween(x, WALL_TOP + 6, x - sway, LAND_Y - 4);
  }
}
