import Phaser from 'phaser';
import { WORLD_W, WORLD_H } from '../config';
import { createUnits, orderMove, updateUnits, type Unit } from '../sim/units';
import { renderTerrain, renderPersonSprite, renderVehicleSprite } from '../world/terrain';
import { TYPES } from '../sim/templates';
import { View } from '../input/view';
import { Controls } from '../input/controls';
import { Hud } from '../ui/hud';

export const DPR = Math.min(window.devicePixelRatio || 1, 2);
const TERRAIN_SCALE = 1.5;
const SPRITE_SCALE = 3;

interface Dust { x: number; y: number; vx: number; vy: number; t: number; life: number; r0: number }
const MAX_DUST = 400;

export class GameScene extends Phaser.Scene {
  units: Unit[] = createUnits();
  view = new View();
  controls!: Controls;
  hud!: Hud;
  private sprites = new Map<number, Phaser.GameObjects.Image>();
  private below!: Phaser.GameObjects.Graphics;
  private above!: Phaser.GameObjects.Graphics;
  private markers: { x: number; y: number; t: number }[] = [];
  private dust: Dust[] = [];
  private hudTimer = 0;

  constructor() { super('game'); }

  create() {
    const terrain = renderTerrain(TERRAIN_SCALE);
    this.textures.addCanvas('terrain', terrain);
    for (const [key, t] of Object.entries(TYPES))
      this.textures.addCanvas(key, t.sprite.kind === 'person'
        ? renderPersonSprite(t.sprite.palette, SPRITE_SCALE)
        : renderVehicleSprite(SPRITE_SCALE));
    this.add.image(0, 0, 'terrain').setOrigin(0, 0).setScale(WORLD_W / terrain.width, WORLD_H / terrain.height).setDepth(0);
    this.below = this.add.graphics().setDepth(1);
    this.above = this.add.graphics().setDepth(100);
    for (const u of this.units)
      this.sprites.set(u.id, this.add.image(u.x, u.y, u.type).setScale(1 / SPRITE_SCALE).setDepth(2));

    const cam = this.cameras.main;
    cam.setOrigin(0, 0);
    this.view.resize(this.scale.width, this.scale.height);
    this.view.maxZoom = 2.5 * DPR;
    this.view.zoom = 1.15 * DPR;
    const cx = this.units.reduce((a, u) => a + u.x, 0) / this.units.length;
    const cy = this.units.reduce((a, u) => a + u.y, 0) / this.units.length;
    this.view.centerOn(cx, cy - 60);

    this.hud = new Hud(terrain);
    this.controls = new Controls(this, this.view, this.units, this.hud, (x, y) => this.command(x, y), DPR);
    this.scale.on('resize', (s: Phaser.Structs.Size) => this.view.resize(s.width, s.height));

    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.hud.toast(coarse
      ? 'Tap a unit to select it, then tap the ground to move. Drag to pan, pinch to zoom.'
      : 'Click/drag to select, right-click to move, wheel to zoom, WASD to scroll.', 5500);

    const self = this;
    // handle for automated tests / debugging
    (window as unknown as { __game: unknown }).__game = { scene: this, units: this.units, view: this.view, DPR, TYPES, get dustCount() { return self.dust.length; } };
  }

  private command(wx: number, wy: number) {
    orderMove(this.units.filter(u => u.selected), wx, wy);
    this.markers.push({ x: wx, y: wy, t: 0 });
  }

  /** A few tiny dust specks kicked up at the foot that just landed. */
  private spawnDust() {
    for (const u of this.units) {
      if (!u.stepped || !TYPES[u.type].dust) continue;
      const back = u.heading + Math.PI, side = u.heading + (Math.PI / 2) * u.stepSide;
      const fx = u.x + Math.cos(back) * u.r * 0.55 + Math.cos(side) * u.r * 0.4;
      const fy = u.y + Math.sin(back) * u.r * 0.55 + Math.sin(side) * u.r * 0.4;
      const n = 2 + (Math.random() < 0.5 ? 1 : 0);
      for (let i = 0; i < n && this.dust.length < MAX_DUST; i++) {
        const a = back + (Math.random() - 0.5) * 2.2, sp = 6 + Math.random() * 14;
        this.dust.push({ x: fx + (Math.random() - 0.5) * 3, y: fy + (Math.random() - 0.5) * 3,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.45 + Math.random() * 0.4, r0: 0.8 + Math.random() * 0.8 });
      }
    }
  }

  private drawDust(g: Phaser.GameObjects.Graphics, dt: number) {
    for (const d of this.dust) {
      d.t += dt; const drag = Math.max(0, 1 - 2.4 * dt);
      d.vx *= drag; d.vy *= drag; d.x += d.vx * dt; d.y += d.vy * dt;
    }
    this.dust = this.dust.filter(d => d.t < d.life);
    for (const d of this.dust) {
      const k = d.t / d.life;
      g.fillStyle(0xcdbb92, 0.55 * (1 - k) * (1 - k * 0.3)).fillCircle(d.x, d.y, d.r0 * (1 + k * 1.6));
    }
  }

  update(_t: number, delta: number) {
    const dt = Math.min(0.05, delta / 1000);
    this.controls.update(dt);
    updateUnits(this.units, dt);
    this.spawnDust();
    const v = this.view, cam = this.cameras.main;
    cam.setZoom(v.zoom); cam.setScroll(v.x, v.y);
    const css = DPR / v.zoom; // world units per CSS pixel

    const b = this.below; b.clear();
    this.drawDust(b, dt);
    for (const u of this.units) {
      const s = this.sprites.get(u.id)!;
      const tpl = TYPES[u.type];
      const sway = tpl.gait ? Math.sin(u.gaitPhase) * 0.1 * Math.min(1, u.speedNow / u.speed) : 0; // body rocks with each step
      s.setPosition(u.x, u.y).setRotation(u.heading + sway).setDepth(2 + u.y / 10000);
      b.fillStyle(0x000000, 0.28).fillEllipse(u.x + 2, u.y + 3, (u.r + 1) * 2, u.r * 1.7);
      if (u.selected) {
        b.lineStyle(2.2 * css, 0x7dff6a, 1).strokeEllipse(u.x, u.y, (u.r + 5) * 2, (u.r + 5) * 1.7);
        b.lineStyle(1.5 * css, 0x7dff6a, 0.55);
        let px = u.x, py = u.y;
        for (const p of u.path) {
          const len = Math.hypot(p.x - px, p.y - py), n = Math.max(1, Math.floor(len / (9 * css)));
          for (let i = 0; i < n; i += 2) {
            const a = i / n, c = Math.min(1, (i + 1) / n);
            b.lineBetween(px + (p.x - px) * a, py + (p.y - py) * a, px + (p.x - px) * c, py + (p.y - py) * c);
          }
          px = p.x; py = p.y;
        }
      }
    }
    for (const m of this.markers) m.t += dt;
    this.markers = this.markers.filter(m => m.t < 0.9);
    for (const m of this.markers) {
      const k = m.t / 0.9;
      b.lineStyle(2.5 * css, 0x7dff6a, 1 - k).strokeCircle(m.x, m.y, (8 + k * 20) * css);
    }

    const a = this.above; a.clear();
    for (const u of this.units) if (u.selected) {
      a.fillStyle(0x000000, 0.6).fillRect(u.x - 12, u.y - u.r - 12, 24, 4);
      a.fillStyle(0x7dff6a, 1).fillRect(u.x - 12, u.y - u.r - 12, 24 * u.hp / u.maxHp, 4);
    }
    const box = this.controls.box;
    if (box) {
      const p0 = v.toWorld(Math.min(box.sx, box.cx), Math.min(box.sy, box.cy));
      const p1 = v.toWorld(Math.max(box.sx, box.cx), Math.max(box.sy, box.cy));
      a.fillStyle(0x7dff6a, 0.14).fillRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
      a.lineStyle(1.5 * css, 0x7dff6a, 0.9).strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    }

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.08; this.hud.render(this.units, v); }
  }
}
