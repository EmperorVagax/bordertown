/** Canvas art for weapons (no Phaser), drawn pointing along +x from the butt at x = 0. */
import type { WeaponLook } from './weapons';

export function renderWeaponSprite(l: WeaponLook, scale: number): HTMLCanvasElement {
  const pad = 1;
  const c = document.createElement('canvas');
  c.width = Math.ceil((l.length + pad * 2) * scale); c.height = Math.ceil((l.width + pad * 2 + 2) * scale);
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(pad, c.height / scale / 2);
  const hw = l.width / 2, L = l.length, gf = l.gripFrac;
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0.6, -hw + 0.9, L, l.width);                 // shadow
  if (l.style === 'rifle') {
    g.fillStyle = l.stock; g.fillRect(0, -hw, L * gf, l.width);                             // stock
    g.fillStyle = l.body; g.fillRect(L * 0.34, -hw * 0.85, L * 0.3, l.width * 0.85);        // receiver
    g.fillRect(L * 0.6, -hw * 0.45, L * 0.4, l.width * 0.45);                               // barrel
    g.fillStyle = l.stock; g.fillRect(L * 0.48, -hw * 0.8, L * 0.14, l.width * 0.8);        // handguard
  } else if (l.style === 'pistol') {
    g.fillStyle = l.stock; g.fillRect(0, -hw, L * gf, l.width);                             // grip, seen from above
    g.fillStyle = l.body; g.fillRect(L * gf * 0.8, -hw * 0.8, L * (1 - gf * 0.8), l.width * 0.8); // slide
    g.fillStyle = '#4a4a4a'; g.fillRect(L * 0.55, -hw * 0.25, L * 0.4, l.width * 0.2);      // slide highlight
  } else {
    g.fillStyle = l.stock; g.fillRect(0, -hw, L * gf, l.width);                             // rubber grip
    g.fillStyle = '#5a5a5a'; g.fillRect(L * gf - 0.4, -hw - 0.3, 0.8, l.width + 0.6);       // guard ring
    g.fillStyle = l.body; g.beginPath();                                                    // shaft, rounded tip
    g.moveTo(L * gf, -hw * 0.85); g.lineTo(L - hw, -hw * 0.85); g.arc(L - hw, 0, hw * 0.85, -Math.PI / 2, Math.PI / 2);
    g.lineTo(L * gf, hw * 0.85); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(L * gf, -hw * 0.6, L * (1 - gf) - hw, l.width * 0.2);
  }
  return c;
}
