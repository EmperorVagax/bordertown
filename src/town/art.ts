/**
 * Top-down art for the town's lots: a ruin (rubble inside broken walls), the apartment block and a
 * garage. Canvas 2D, in world px; ruins and the apartments are baked into the terrain, a garage is drawn
 * onto its own canvas when it is built.
 */
import { TS } from '../config';
import type { Building } from '../world/map';

type G = CanvasRenderingContext2D;

/** A bombed-out building: a scorched floor, stumps of wall and heaps of rubble. Same look every run. */
export function drawRuin(g: G, b: Building) {
  const px = b.x * TS, py = b.y * TS, w = b.w * TS, h = b.h * TS, t = 4;
  let s = b.x * 131 + b.y * 17 + 7;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(px + 3, py + 4, w, h);
  g.fillStyle = '#6e6658'; g.fillRect(px, py, w, h);                     // bare floor
  g.fillStyle = 'rgba(20,16,12,.35)';                                     // scorch marks
  for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(px + rnd() * w, py + rnd() * h, 8 + rnd() * 10, 6 + rnd() * 7, rnd() * 3, 0, 7); g.fill(); }
  // what is left of the walls: runs along each side with gaps blown out of them
  g.fillStyle = b.color;
  const run = (x0: number, y0: number, len: number, horiz: boolean) => {
    let at = 0;
    while (at < len) {
      const seg = 6 + rnd() * 18, gap = 4 + rnd() * 14;
      const l = Math.min(seg, len - at);
      if (horiz) g.fillRect(x0 + at, y0, l, t); else g.fillRect(x0, y0 + at, t, l);
      at += seg + gap;
    }
  };
  run(px, py, w, true); run(px, py + h - t, w, true); run(px, py, h, false); run(px + w - t, py, h, false);
  // rubble heaps: chunks of the wall colour and grey concrete
  for (let i = 0; i < 26; i++) {
    const x = px + 3 + rnd() * (w - 10), y = py + 3 + rnd() * (h - 10), sz = 2 + rnd() * 5;
    g.fillStyle = rnd() < 0.5 ? b.color : ['#8b877d', '#a29d90', '#5f5a51'][(rnd() * 3) | 0];
    g.save(); g.translate(x, y); g.rotate(rnd() * 3); g.fillRect(-sz / 2, -sz / 2, sz, sz * (0.6 + rnd() * 0.6)); g.restore();
  }
  g.strokeStyle = '#3b2c20'; g.lineWidth = 2;                             // a few charred beams
  for (let i = 0; i < 2; i++) {
    const x = px + 6 + rnd() * (w - 12), y = py + 6 + rnd() * (h - 12), a = rnd() * 3, l = 10 + rnd() * 12;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
}

/** The one building still standing: a flat-roofed block with roof vents, a water tank and a stairwell. */
export function drawApartment(g: G, b: Building) {
  const px = b.x * TS, py = b.y * TS, w = b.w * TS, h = b.h * TS;
  g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(px + 6, py + 7, w, h);
  g.fillStyle = '#2d2d2d'; g.fillRect(px, py, w, h);
  g.fillStyle = b.color; g.fillRect(px + 2, py + 2, w - 4, h - 4);
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 1;                     // roof slabs
  for (let x = px + 2 + TS; x < px + w - 2; x += TS) { g.beginPath(); g.moveTo(x, py + 2); g.lineTo(x, py + h - 2); g.stroke(); }
  g.fillStyle = '#6f6470'; g.fillRect(px + 8, py + 8, 18, 14);           // stairwell hut
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(px + 8, py + 8, 18, 3);
  g.fillStyle = '#9aa3a8'; g.beginPath(); g.arc(px + w - 18, py + 18, 8, 0, 7); g.fill(); // water tank
  g.fillStyle = '#7c858a'; g.beginPath(); g.arc(px + w - 18, py + 18, 5, 0, 7); g.fill();
  g.fillStyle = '#555'; for (const [x, y] of [[0.45, 0.7], [0.6, 0.7], [0.75, 0.7]]) g.fillRect(px + w * x, py + h * y, 5, 5); // vents
  g.strokeStyle = '#ddd'; g.lineWidth = 1;                               // washing line
  g.beginPath(); g.moveTo(px + 32, py + h - 12); g.lineTo(px + w - 34, py + h - 16); g.stroke();
  for (const [i, c] of ['#c4392f', '#e8e2c8', '#3d6fa0'].entries()) { g.fillStyle = c; g.fillRect(px + 40 + i * 14, py + h - 15 - i, 6, 7); }
}

/** A garage built on a lot: the ruin cleared, a corrugated roof and a big roller door on the road side. */
export function renderGarage(b: Building, scale: number, doorNorth: boolean): HTMLCanvasElement {
  const w = b.w * TS, h = b.h * TS, pad = 8;
  const c = document.createElement('canvas');
  c.width = Math.round((w + pad) * scale); c.height = Math.round((h + pad) * scale);
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(6, 7, w, h);
  g.fillStyle = '#2d2d2d'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#7b8288'; g.fillRect(2, 2, w - 4, h - 4);                // metal roof
  g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 1;                     // corrugation
  for (let x = 6; x < w - 2; x += 5) { g.beginPath(); g.moveTo(x, 2); g.lineTo(x, h - 2); g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(2, 2, w - 4, 6);
  const dy = doorNorth ? 0 : h - 6, dw = Math.min(w - 16, 3 * TS);
  g.fillStyle = '#c9a23a'; g.fillRect((w - dw) / 2, dy, dw, 6);            // roller door
  g.fillStyle = 'rgba(0,0,0,.35)';
  for (let x = (w - dw) / 2 + 4; x < (w + dw) / 2; x += 6) g.fillRect(x, dy + 1, 2, 4);
  g.fillStyle = 'rgba(255,255,255,.9)'; g.font = 'bold 11px system-ui,sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('GARAGE', w / 2, h / 2);
  return c;
}
