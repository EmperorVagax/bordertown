/** Canvas art for weapons (no Phaser), drawn pointing along +x from the butt at x = 0. */
import type { WeaponLook } from './weapons';

export function renderWeaponSprite(l: WeaponLook, scale: number): HTMLCanvasElement {
  const pad = 1;
  const c = document.createElement('canvas');
  c.width = Math.ceil((l.length + pad * 2) * scale); c.height = Math.ceil((l.width + pad * 2 + 2) * scale);
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(pad, c.height / scale / 2);
  const hw = l.width / 2;
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0.6, -hw + 0.9, l.length, l.width);        // shadow
  g.fillStyle = l.stock; g.fillRect(0, -hw, l.length * 0.36, l.width);                      // stock
  g.fillStyle = l.body; g.fillRect(l.length * 0.34, -hw * 0.85, l.length * 0.3, l.width * 0.85); // receiver
  g.fillRect(l.length * 0.6, -hw * 0.45, l.length * 0.4, l.width * 0.45);                  // barrel
  g.fillStyle = l.stock; g.fillRect(l.length * 0.48, -hw * 0.8, l.length * 0.14, l.width * 0.8); // handguard
  return c;
}
