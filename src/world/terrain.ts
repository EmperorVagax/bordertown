import { TS, W, H, WORLD_W, WORLD_H, GATE_X0, GATE_X1, WALL_Y0, WALL_Y1, FOOT_X, STOP_LINE_Y, BOOTH_X, BOOTH_Y } from '../config';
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
  // dirt footpath for people on foot, beside the main road (worn, slightly ragged edges)
  {
    const x0 = FOOT_X * TS + 4, w = TS - 10;
    g.fillStyle = '#7d6a4b'; g.fillRect(x0 - 2, 0, w + 4, WORLD_H);
    g.fillStyle = '#9a8460'; g.fillRect(x0, 0, w, WORLD_H);
    for (let y = 0; y < WORLD_H; y += 6) {
      g.fillStyle = 'rgba(70,58,38,.35)'; g.fillRect(x0 - 3 + rnd() * 3, y, 2 + rnd() * 2, 4 + rnd() * 4);
      g.fillRect(x0 + w - rnd() * 3, y + 2, 2 + rnd() * 2, 4 + rnd() * 4);
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,240,200,.12)' : 'rgba(60,45,25,.18)';
      g.fillRect(x0 + 3 + rnd() * (w - 8), y + rnd() * 4, 2 + rnd() * 3, 2);
    }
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
  // zebra crossing where the footpath crosses the town road
  g.fillStyle = 'rgba(240,240,232,.8)';
  for (let y = 23 * TS + 4; y < 25 * TS - 4; y += 9) g.fillRect(FOOT_X * TS + 4, y, TS - 10, 5);

  // border strip + wall
  g.fillStyle = 'rgba(200,60,50,.18)';
  g.fillRect(0, (WALL_Y0 - 1) * TS, WORLD_W, 4 * TS);
  for (let x = 0; x < W; x++) {
    if ((x >= GATE_X0 && x <= GATE_X1) || x === FOOT_X) continue;
    const px = x * TS, py = WALL_Y0 * TS;
    g.fillStyle = '#3a3b3c'; g.fillRect(px, py + 4, TS, TS * 2 - 4);
    g.fillStyle = '#8f9396'; g.fillRect(px, py, TS, TS * 2 - 6);
    g.fillStyle = '#a9adb0'; g.fillRect(px + 2, py + 2, TS - 4, 6);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(px + TS - 2, py, 2, TS * 2 - 6);
  }
  for (const gx of [GATE_X0 * TS - 6, (GATE_X1 + 1) * TS - 2]) {
    g.fillStyle = '#c4392f'; g.fillRect(gx, WALL_Y0 * TS - 2, 8, TS * 2 + 4);
  }
  // rest post on the east side where the road barrier's arm lies when it is down (the arm is drawn live)
  g.fillStyle = '#222'; g.fillRect((GATE_X1 + 1) * TS - 6, WALL_Y0 * TS + 4, 8, 8);

  // checkpoint: stop line across the footpath (a painted plank), with STOP just past it
  g.fillStyle = 'rgba(245,245,240,.92)';
  g.fillRect(FOOT_X * TS + 1, STOP_LINE_Y * TS - 3, TS - 4, 5);
  g.font = 'bold 8px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
  g.fillStyle = 'rgba(250,250,245,.8)';
  g.fillText('STOP', FOOT_X * TS + TS / 2 - 1, STOP_LINE_Y * TS + 4);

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
    if (b.label && b.showLabel) {
      g.fillStyle = 'rgba(255,255,255,.9)'; g.font = 'bold 12px system-ui,sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(b.label, px + w / 2, py + h / 2);
    }
  }
  // booth, drawn without a roof so the seated inspector shows: floor, walls, a window onto the path,
  // a desk under the window and a chair (the inspector's sprite sits on it)
  {
    const px = BOOTH_X * TS, py = BOOTH_Y * TS, w = TS, h = TS * 2, t = 4;
    const midY = py + TS * 1.5; // the inspector sits level with the window at the check spot
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(px + 4, py + 5, w, h);
    g.fillStyle = '#b9b2a2'; g.fillRect(px, py, w, h);                                   // floor
    g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 1;
    for (let y = py + 6; y < py + h; y += 6) { g.beginPath(); g.moveTo(px + t, y); g.lineTo(px + w - t, y); g.stroke(); }
    g.fillStyle = '#e4e7ea';                                                              // walls
    g.fillRect(px, py, w, t); g.fillRect(px, py + h - t, w, t); g.fillRect(px, py, t, h);
    g.fillRect(px + w - t, py, t, TS + 2); g.fillRect(px + w - t, py + h - 6, t, 6);      // east wall, window gap
    g.fillStyle = '#7fb3cf'; g.fillRect(px + w - t + 1, py + TS + 2, t - 2, h - TS - 8);  // window glass
    g.fillStyle = '#5a4632'; g.fillRect(px + w - t - 6, py + TS + 2, 6, h - TS - 8);      // desk under the window
    g.fillStyle = '#efe6cf'; g.fillRect(px + w - t - 5, midY - 6, 4, 5);                  // papers on the desk
    g.fillStyle = '#2d3a4f'; g.beginPath(); g.arc(px + TS / 2 - 1, midY, 7, 0, 7); g.fill(); // chair seat
    g.fillRect(px + t, midY - 8, 3, 16);                                                  // chair back
    g.fillStyle = '#c4392f'; g.fillRect(px + t, py + t, w - 2 * t, 3);                    // red trim along the top wall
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
