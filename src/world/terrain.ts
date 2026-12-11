import { TS, W, H, WORLD_W, WORLD_H, GATE_X0, GATE_X1, WALL_Y0, WALL_Y1, LANE_X, STOP_LINE_Y, BOOTH_X, BOOTH_Y } from '../config';
import { world } from './map';

/** Pre-renders the whole map to a canvas (world units * scale pixels). */
export function renderTerrain(scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(WORLD_W * scale);
  c.height = Math.round(WORLD_H * scale);
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  let seed = 99;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const cc = (n: number) => n * TS + TS / 2;

  g.fillStyle = '#6f7a46'; g.fillRect(0, 0, WORLD_W, WALL_Y0 * TS);
  g.fillStyle = '#58783f'; g.fillRect(0, (WALL_Y1 + 1) * TS, WORLD_W, WORLD_H - (WALL_Y1 + 1) * TS);
  for (let i = 0; i < 3500; i++) {
    const x = rnd() * WORLD_W, y = rnd() * WORLD_H;
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)';
    g.fillRect(x, y, 4 + rnd() * 10, 3 + rnd() * 6);
  }
  // roads
  g.fillStyle = '#4a4a46';
  g.fillRect(GATE_X0 * TS - 4, 0, (GATE_X1 - GATE_X0 + 1) * TS + 8, WORLD_H);
  g.fillRect(6 * TS, 23 * TS, 52 * TS, 2 * TS);
  g.fillStyle = '#3c3c39';
  g.fillRect(GATE_X0 * TS, 0, 2, WORLD_H);
  g.fillRect((GATE_X1 + 1) * TS - 2, 0, 2, WORLD_H);
  g.fillStyle = 'rgba(230,220,150,.6)';
  for (let y = 0; y < WORLD_H; y += 40) g.fillRect(32 * TS - 2, y, 4, 20);
  for (let x = 6 * TS; x < 58 * TS; x += 40) if (x < 30 * TS || x > 34 * TS) g.fillRect(x, 24 * TS - 2, 20, 4);

  // border strip + wall
  g.fillStyle = 'rgba(200,60,50,.18)';
  g.fillRect(0, (WALL_Y0 - 1) * TS, WORLD_W, 4 * TS);
  for (let x = 0; x < W; x++) {
    if (x >= GATE_X0 && x <= GATE_X1) continue;
    const px = x * TS, py = WALL_Y0 * TS;
    g.fillStyle = '#3a3b3c'; g.fillRect(px, py + 4, TS, TS * 2 - 4);
    g.fillStyle = '#8f9396'; g.fillRect(px, py, TS, TS * 2 - 6);
    g.fillStyle = '#a9adb0'; g.fillRect(px + 2, py + 2, TS - 4, 6);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(px + TS - 2, py, 2, TS * 2 - 6);
  }
  for (const gx of [GATE_X0 * TS - 6, (GATE_X1 + 1) * TS - 2]) {
    g.fillStyle = '#c4392f'; g.fillRect(gx, WALL_Y0 * TS - 2, 8, TS * 2 + 4);
  }
  g.fillStyle = '#e8e8e8'; g.fillRect(GATE_X0 * TS + 6, WALL_Y0 * TS - 10, 18, 4);
  g.fillStyle = '#c4392f'; g.fillRect(GATE_X0 * TS + 12, WALL_Y0 * TS - 10, 6, 4);

  // checkpoint: stop line across the inbound lane, with STOP painted just past it
  g.fillStyle = 'rgba(245,245,240,.9)';
  g.fillRect(LANE_X * TS, STOP_LINE_Y * TS - 3, 2 * TS - 2, 5);
  g.font = 'bold 11px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
  g.fillStyle = 'rgba(245,245,240,.75)';
  g.fillText('STOP', (LANE_X + 1) * TS - 1, STOP_LINE_Y * TS + 5);

  for (const t of world.trees) {
    const cx = cc(t.x), cy = cc(t.y);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(cx + 3, cy + 5, t.r, t.r * .8, 0, 0, 7); g.fill();
    g.fillStyle = t.rock ? '#868a86' : '#2f5a2c'; g.beginPath(); g.arc(cx, cy, t.r, 0, 7); g.fill();
    g.fillStyle = t.rock ? '#a3a7a2' : '#3f7a38'; g.beginPath(); g.arc(cx - 3, cy - 3, t.r * (t.rock ? .55 : .6), 0, 7); g.fill();
  }
  for (const b of world.buildings) {
    const px = b.x * TS, py = b.y * TS, w = b.w * TS, h = b.h * TS;
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(px + 5, py + 6, w, h);
    g.fillStyle = '#2d2d2d'; g.fillRect(px, py, w, h);
    g.fillStyle = b.color; g.fillRect(px + 2, py + 2, w - 4, h - 4);
    g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(px + 2, py + 2, w - 4, 7);
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(px + w / 2, py + 2); g.lineTo(px + w / 2, py + h - 2); g.stroke();
    if (b.label) {
      g.fillStyle = 'rgba(255,255,255,.9)'; g.font = 'bold 12px system-ui,sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(b.label, px + w / 2, py + h / 2);
    }
  }
  // booth: a window facing the lane and a roof vent
  {
    const px = BOOTH_X * TS, py = BOOTH_Y * TS;
    g.fillStyle = '#9ec0d4'; g.fillRect(px + TS - 8, py + 8, 5, TS * 2 - 16);
    g.fillStyle = '#5a6670'; g.fillRect(px + 4, py + 4, TS - 8, 3);
  }
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = 'bold 13px system-ui,sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText('BORDER CROSSING', 32 * TS, WALL_Y0 * TS - 22);
  g.fillStyle = 'rgba(255,255,255,.35)';
  g.fillText('NEIGHBOURING LAND', 12 * TS, 6 * TS);
  g.fillText('OUR COUNTRY', 12 * TS, (WALL_Y1 + 3) * TS);
  return c;
}

import type { PersonPalette } from '../sim/templates';

/** Generic top-down human (facing +x): shoulders, head, cap, optional carried gear. */
export function renderPersonSprite(p: PersonPalette, scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 32 * scale; c.height = 32 * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(16, 16);
  if (p.gear) { g.fillStyle = p.gear; g.fillRect(3, 5, 11, 2.5); }                         // carried item
  g.fillStyle = p.outline; g.beginPath(); g.ellipse(-1, 0, 6.2, 9.2, 0, 0, 7); g.fill();   // shoulders
  g.fillStyle = p.jacket; g.beginPath(); g.ellipse(-1, 0, 4.6, 7.4, 0, 0, 7); g.fill();
  g.fillStyle = p.skin; g.beginPath(); g.arc(1.5, 0, 4.2, 0, 7); g.fill();                  // head
  g.fillStyle = p.hat; g.beginPath(); g.arc(0.8, 0, 4.4, Math.PI * 0.55, Math.PI * 1.45, true); g.fill(); // cap
  g.beginPath(); g.arc(0.2, 0, 3.4, 0, 7); g.fill();
  return c;
}

/** Where the exhaust pipe opens, in sprite-local world px (x forward, y to the right). */
export const EXHAUST = { x: -21, y: 6.25 };

export function renderVehicleSprite(scale: number): HTMLCanvasElement {
  const w = 44, h = 32;
  const c = document.createElement('canvas');
  c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(w / 2, h / 2);
  g.fillStyle = '#1a1a1a'; g.fillRect(-21, 5, 4, 2.5);   // exhaust pipe sticking out the back
  g.fillStyle = '#2b2f26'; g.fillRect(-18, -11, 36, 22);
  g.fillStyle = '#6a7d4a'; g.fillRect(-16, -9, 32, 18);
  g.fillStyle = '#9ec0d4'; g.fillRect(4, -7, 8, 14);
  g.fillStyle = '#222';
  g.fillRect(-18, -12, 8, 4); g.fillRect(-18, 8, 8, 4); g.fillRect(10, -12, 8, 4); g.fillRect(10, 8, 8, 4);
  return c;
}

export { H };
