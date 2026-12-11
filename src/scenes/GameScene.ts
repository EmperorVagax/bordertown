import Phaser from 'phaser';
import { WORLD_W, WORLD_H } from '../config';
import { createUnits, orderMove, updateUnits, type Unit } from '../sim/units';
import { renderTerrain, renderUnitSprite } from '../world/terrain';
import { View } from '../input/view';
import { Controls } from '../input/controls';
import { Hud } from '../ui/hud';

export const DPR = Math.min(window.devicePixelRatio || 1, 2);
const TERRAIN_SCALE = 1.5;
const SPRITE_SCALE = 3;

export class GameScene extends Phaser.Scene {
  units: Unit[] = createUnits();
  view = new View();
  controls!: Controls;
  hud!: Hud;
  private sprites = new Map<number, Phaser.GameObjects.Image>();
  private below!: Phaser.GameObjects.Graphics;
  private above!: Phaser.GameObjects.Graphics;
  private markers: { x: number; y: number; t: number }[] = [];
  private hudTimer = 0;

  constructor() { super('game'); }

  create() {
    const terrain = renderTerrain(TERRAIN_SCALE);
    this.textures.addCanvas('terrain', terrain);
    this.textures.addCanvas('ranger', renderUnitSprite('ranger', SPRITE_SCALE));
    this.textures.addCanvas('jeep', renderUnitSprite('jeep', SPRITE_SCALE));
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

    // handle for automated tests / debugging
    (window as unknown as { __game: unknown }).__game = { scene: this, units: this.units, view: this.view, DPR };
  }

  private command(wx: number, wy: number) {
    orderMove(this.units.filter(u => u.selected), wx, wy);
    this.markers.push({ x: wx, y: wy, t: 0 });
  }

  update(_t: number, delta: number) {
    const dt = Math.min(0.05, delta / 1000);
    this.controls.update(dt);
    updateUnits(this.units, dt);
    const v = this.view, cam = this.cameras.main;
    cam.setZoom(v.zoom); cam.setScroll(v.x, v.y);
    const css = DPR / v.zoom; // world units per CSS pixel

    const b = this.below; b.clear();
    for (const u of this.units) {
      const s = this.sprites.get(u.id)!;
      s.setPosition(u.x, u.y).setRotation(u.heading).setDepth(2 + u.y / 10000);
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
