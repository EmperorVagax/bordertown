import Phaser from 'phaser';
import type { Unit } from '../sim/units';
import { onMap } from '../sim/units';
import { type Combat, type ShotEvent, aimCone, muzzle, weaponDef, weaponPose, swingOf, isDown } from '../combat/combat';
import { resistanceFraction } from '../combat/subdual';
import { WEAPONS } from '../combat/weapons';
import { healthFraction, isAlive, isHurt } from '../combat/health';
import { staminaFraction, staminaBarAlpha } from '../sim/stamina';
import { FX, bloodSplat, deadBarAlpha, dizzyStars, bloodLook } from '../combat/effects';
import { addBlood, type Blood } from '../combat/blood';
import { renderWeaponSprite } from '../combat/render';

interface Tracer { from: { x: number; y: number }; to: { x: number; y: number }; t: number }
interface Puff { x: number; y: number; vx: number; vy: number; t: number; life: number }
interface Float { x: number; y: number; t: number; text: Phaser.GameObjects.Text }

const WEAPON_SCALE = 3;

/**
 * Draws combat: weapons on the soldiers (slung or raised), the aim cone, tracers, muzzle flash,
 * blood on the ground, hit flashes, floating damage and health bars on the wounded.
 */
/** A small four-pointed star. */
function star(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, color: number, alpha: number) {
  g.fillStyle(color, alpha).fillTriangle(x - r, y, x + r, y, x, y - r * 1.6).fillTriangle(x - r, y, x + r, y, x, y + r * 1.6)
    .fillTriangle(x, y - r, x, y + r, x - r * 1.6, y).fillTriangle(x, y - r, x, y + r, x + r * 1.6, y);
}

export class CombatLayer {
  private decals: Phaser.GameObjects.Graphics;   // blood on the ground, redrawn only when it changes
  private drawnVersion = -1;                      // blood.version last drawn
  private g: Phaser.GameObjects.Graphics;        // per-frame overlay: cones, tracers, bars
  private weapons = new Map<number, Phaser.GameObjects.Image>();
  private tracers: Tracer[] = [];
  private flashes: { x: number; y: number; t: number }[] = [];
  private puffs: Puff[] = [];
  private hitT = new Map<number, number>();
  private floats: Float[] = [];
  private targetMarks: { id: number; t: number }[] = [];
  private swings: { x: number; y: number; dir: number; t: number; hit: boolean }[] = []; // baton strikes
  private downT = new Map<number, number>(); // s since each unit was knocked down (its bar fades out)
  private clock = 0; // s, drives looping effects
  private fullT = new Map<number, number>(); // s each unit's stamina has been full (its bar fades out)
  private deadT = new Map<number, number>(); // s since each unit died (its health bar fades out)

  constructor(private scene: Phaser.Scene, private combat: Combat, private sprite: (id: number) => Phaser.GameObjects.Image | undefined,
    private blood: Blood) {
    for (const [id, w] of Object.entries(WEAPONS))
      scene.textures.addCanvas(`weapon-${id}`, renderWeaponSprite(w.look, WEAPON_SCALE));
    this.decals = scene.add.graphics().setDepth(1.5);
    this.g = scene.add.graphics().setDepth(90);
  }

  /** Red ring pulse on a unit that was just ordered attacked. */
  markTarget(u: Unit) { this.targetMarks.push({ id: u.id, t: 0 }); }

  onShots(shots: ShotEvent[], units: Unit[]) {
    for (const s of shots) {
      const t = units.find(u => u.id === s.target);
      const dir = Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x);
      if (s.kind === 'melee') {                         // a swing: a quick arc, a blue flash and number on a hit
        const sh = units.find(u => u.id === s.shooter);
        if (sh) this.swings.push({ x: sh.x, y: sh.y, dir: Math.atan2(s.to.y - sh.y, s.to.x - sh.x), t: 0, hit: s.hit });
        if (s.hit) { this.hitT.set(s.target, -FX.hitFlash); if (t) this.float(t.x, t.y - t.r - 8, s.downed ? 'down' : `-${s.subdual}`, FX.subdual.text); }
        else if (t) this.float(t.x, t.y - t.r - 8, 'miss', '#d8d8c8');
        continue;
      }
      this.tracers.push({ from: s.from, to: s.to, t: 0 });
      this.flashes.push({ x: s.from.x, y: s.from.y, t: 0 });
      if (s.hit) {
        addBlood(this.blood, bloodSplat(s.to, dir, Math.random, s.killed ? 1.6 : 1));
        this.hitT.set(s.target, FX.hitFlash);
        if (t) this.float(t.x, t.y - t.r - 8, `-${s.damage}`, '#ff6a5a');
      } else {
        for (let i = 0; i < FX.impactDust.count; i++) {
          const a = Math.random() * Math.PI * 2, sp = 8 + Math.random() * 18;
          this.puffs.push({ x: s.to.x, y: s.to.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: FX.impactDust.life * (0.6 + Math.random() * 0.6) });
        }
        if (t) this.float(t.x, t.y - t.r - 8, 'miss', '#d8d8c8');
      }
    }
  }

  private float(x: number, y: number, msg: string, color: string) {
    const text = this.scene.add.text(x, y, msg, { fontFamily: 'system-ui,sans-serif', fontStyle: 'bold', fontSize: '30px', color, stroke: '#000', strokeThickness: 5 })
      .setOrigin(0.5, 1).setScale(1 / 3).setDepth(101);
    this.floats.push({ x, y, t: 0, text });
  }

  update(units: Unit[], dt: number, css: number) {
    if (this.drawnVersion !== this.blood.version) {  // new blood, or some swept away
      this.decals.clear();
      for (const b of this.blood.blobs) { const l = bloodLook(b); if (l.alpha > 0.005) this.decals.fillStyle(l.color, l.alpha).fillCircle(b.x, b.y, b.r); } // drying with age
      this.drawnVersion = this.blood.version;
    }
    // dead bodies lie still, darkened and turned; a hit makes the sprite blink red
    for (const u of units) {
      const s = this.sprite(u.id);
      if (!s) continue;
      // hitT > 0: red flash (wound); < 0: blue flash (non-lethal hit)
      const h0 = this.hitT.get(u.id) ?? 0, blue = h0 < 0, ht = Math.abs(h0) - dt;
      if (ht > 0) this.hitT.set(u.id, blue ? -ht : ht); else this.hitT.delete(u.id);
      // the dead and the knocked out lie flat (their own sprite); prisoners in cuffs are back on their feet,
      // and lie down again on their bunk to sleep
      const lying = !isAlive(u) || (isDown(this.combat, u) && !u.captive) || u.pose === 'lie';
      const key = lying && this.scene.textures.exists(`${u.type}-lying`) ? `${u.type}-lying` : u.type;
      if (s.texture.key !== key) s.setTexture(key);
      if (!isAlive(u)) { s.setTint(0x8a8a8a).setRotation(u.heading + 0.5).setDepth(1.6); continue; }
      if (u.captive) { s.clearTint(); continue; }
      if (lying) { if (ht > 0) s.setTint(FX.subdual.flash); else s.clearTint(); s.setRotation(u.heading - 0.4).setDepth(1.6); continue; }
      if (ht > 0) s.setTint(blue ? FX.subdual.flash : 0xff5040); else s.clearTint();
    }

    const g = this.g; g.clear();
    for (const [id, img] of this.weapons) if (!this.combat.arms.has(id)) { img.destroy(); this.weapons.delete(id); }
    for (const [id, a] of this.combat.arms) {
      const u = units.find(x => x.id === id);
      let img = this.weapons.get(id);
      if (!img) { img = this.scene.add.image(0, 0, `weapon-${a.weapon}`).setScale(1 / WEAPON_SCALE); this.weapons.set(id, img); }
      if (img.texture.key !== `weapon-${a.weapon}`) img.setTexture(`weapon-${a.weapon}`); // switched lethal / non-lethal
      img.setOrigin(1 / (weaponDef(a).look.length + 2), 0.5);
      if (!u || !onMap(u) || !isAlive(u) || isDown(this.combat, u)) { img.setVisible(false); continue; }
      const sp = this.sprite(id);
      const p = weaponPose(a.raise, weaponDef(a), swingOf(a)), c = Math.cos(u.heading), sn = Math.sin(u.heading);
      const rot = sp ? sp.rotation : u.heading;
      img.setVisible(true).setPosition(u.x + c * p.x - sn * p.y, u.y + sn * p.x + c * p.y).setRotation(rot + p.angle)
        .setDepth((sp?.depth ?? 2) + 0.00001);
      const cone = aimCone(a);
      if (cone === null) continue;
      const t = units.find(x => x.id === a.target);
      if (!t) continue;
      const m = muzzle(u, a), dir = Math.atan2(t.y - m.y, t.x - m.x), len = Math.min(FX.aimCone.length, Math.hypot(t.x - m.x, t.y - m.y));
      const l = { x: m.x + Math.cos(dir - cone) * len, y: m.y + Math.sin(dir - cone) * len };
      const r = { x: m.x + Math.cos(dir + cone) * len, y: m.y + Math.sin(dir + cone) * len };
      const k = 1 - cone / weaponDef(a).coneAngle; // 0 just started, 1 about to fire
      g.fillStyle(FX.aimCone.color, 0.14 + 0.16 * k).fillTriangle(m.x, m.y, l.x, l.y, r.x, r.y);
      g.lineStyle(1.2 * css, FX.aimCone.color, 0.5 + 0.4 * k);
      g.lineBetween(m.x, m.y, l.x, l.y); g.lineBetween(m.x, m.y, r.x, r.y);
    }

    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter(f => f.t < FX.muzzleFlash.life);
    for (const f of this.flashes) g.fillStyle(FX.muzzleFlash.color, 1 - f.t / FX.muzzleFlash.life).fillCircle(f.x, f.y, FX.muzzleFlash.r * (1 + f.t * 8));
    for (const tr of this.tracers) tr.t += dt;
    this.tracers = this.tracers.filter(tr => tr.t < FX.tracer.life);
    for (const tr of this.tracers) {
      g.lineStyle(FX.tracer.width * css * 1.5, FX.tracer.color, 1 - tr.t / FX.tracer.life);
      g.lineBetween(tr.from.x, tr.from.y, tr.to.x, tr.to.y);
    }
    for (const p of this.puffs) { p.t += dt; p.vx *= 0.92; p.vy *= 0.92; p.x += p.vx * dt; p.y += p.vy * dt; }
    this.puffs = this.puffs.filter(p => p.t < p.life);
    for (const p of this.puffs) { const k = p.t / p.life; g.fillStyle(FX.impactDust.color, 0.6 * (1 - k)).fillCircle(p.x, p.y, 1.2 + k * 2.5); }

    for (const sw of this.swings) sw.t += dt;
    this.swings = this.swings.filter(sw => sw.t < 0.18);
    for (const sw of this.swings) {                     // the baton's sweep, in front of the swinger
      const k = sw.t / 0.18, r = 20;
      g.lineStyle(2.2 * css, FX.subdual.swingArc, (sw.hit ? 0.9 : 0.5) * (1 - k));
      g.beginPath(); g.arc(sw.x, sw.y, r, sw.dir - 0.9, sw.dir - 0.9 + 1.5 * Math.min(1, k * 2.5)); g.strokePath();
    }

    for (const m of this.targetMarks) m.t += dt;
    this.targetMarks = this.targetMarks.filter(m => m.t < 0.9);
    for (const m of this.targetMarks) {
      const u = units.find(x => x.id === m.id); if (!u) continue;
      const k = m.t / 0.9;
      g.lineStyle(2.5 * css, 0xff5040, 1 - k).strokeCircle(u.x, u.y, u.r + 4 + k * 14);
    }

    // health bars over anyone wounded who is not selected (selected units already show theirs)
    // the dead keep theirs for a moment, then it fades away
    for (const u of units) {
      if (!onMap(u) || u.selected || !isHurt(u)) continue;
      let alpha = 1;
      if (!isAlive(u)) {
        const t = (this.deadT.get(u.id) ?? 0) + dt;
        this.deadT.set(u.id, t);
        alpha = deadBarAlpha(t);
        if (alpha <= 0) continue;
      }
      const w = 24, x = u.x - w / 2, y = u.y - u.r - 12;
      g.fillStyle(0x000000, 0.85 * alpha).fillRect(x - 1, y - 1, w + 2, 6);
      g.fillStyle(isAlive(u) ? 0xe0463a : 0x555555, alpha).fillRect(x, y, w * healthFraction(u), 4);
    }
    // dizzy stars circling over anyone knocked out (until they are cuffed)
    this.clock += dt;
    for (const u of units) {
      if (!onMap(u) || !isAlive(u) || !isDown(this.combat, u) || u.captive) continue;
      const d = FX.dizzy, cx = u.x, cy = u.y - u.r - d.above;
      for (const st of dizzyStars(this.clock + u.id * 0.7)) star(g, cx + st.x, cy + st.y, d.size * (st.front ? 1 : 0.7), d.color, st.front ? 1 : 0.55);
    }
    // the blue resistance bar on anyone hit with non-lethal force (under the health bar if both show);
    // it starts full and drains with each hit; empty when they drop, then it fades like a dead unit's health bar
    for (const [id, res] of this.combat.resist) {
      const u = units.find(x => x.id === id);
      if (!u || !onMap(u) || !isAlive(u) || res.value <= 0) continue;
      let alpha = 1;
      if (isDown(this.combat, u)) {
        const t = (this.downT.get(id) ?? 0) + dt;
        this.downT.set(id, t);
        alpha = deadBarAlpha(t);
        if (alpha <= 0) continue;
      }
      const w = 24, x = u.x - w / 2, y = u.y - u.r - 12 + (isHurt(u) || u.selected ? 6 : 0);
      g.fillStyle(0x000000, 0.85 * alpha).fillRect(x - 1, y - 1, w + 2, 6);
      g.fillStyle(FX.subdual.color, alpha).fillRect(x, y, w * (1 - resistanceFraction(res)), 4); // drains from full: empty = knocked out
    }

    // sprint stamina: a slim cyan bar UNDER the unit's feet (health and the blue resistance bar sit above the head),
    // shown while sprinting or recovering, faded out once full; grey-blue when winded
    for (const u of units) {
      const st = u.stamina;
      if (!st || !onMap(u) || !isAlive(u)) continue;
      const full = st.value >= st.max;
      const ft = full ? (this.fullT.get(u.id) ?? 0) + dt : 0;
      this.fullT.set(u.id, ft);
      const alpha = staminaBarAlpha(st, ft);
      if (alpha <= 0) continue;
      const w = 20, x = u.x - w / 2, y = u.y + u.r + 3;
      g.fillStyle(0x000000, 0.8 * alpha).fillRect(x - 1, y - 1, w + 2, 5);
      g.fillStyle(st.winded ? 0x6f8fa8 : 0x3fe0d0, alpha).fillRect(x, y, w * staminaFraction(st), 3);
    }

    for (const f of this.floats) { f.t += dt; f.text.setPosition(f.x, f.y - FX.floatText.rise * (f.t / FX.floatText.life)).setAlpha(1 - (f.t / FX.floatText.life) ** 2); }
    for (const f of this.floats) if (f.t >= FX.floatText.life) f.text.destroy();
    this.floats = this.floats.filter(f => f.t < FX.floatText.life);
  }
}
