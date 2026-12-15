import { TS, W, H, WORLD_W, WORLD_H, GATE_X0, GATE_X1, WALL_Y0, WALL_Y1, FOOT_X, STOP_LINE_Y, QUEUE_Y0, ZEBRA_Y, BOOTH_X, BOOTH_Y, STAFF_X, STAFF_PATH_Y0, STAFF_PATH_Y1, HUT_X, HUT_Y, HUT_W, HUT_H } from '../config';
import { world } from './map';
import { PRISON_LAYOUT, cellWidth, bunkRect, bucketSpot } from '../prison/prison';
import { VAN } from '../cleanup/van';
import { drawRuin, drawApartment } from '../town/art';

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
  // staff-only dirt track west of the crossing, to the metal gate (narrower and fainter than the footpath)
  {
    let s2 = 4242;
    const r2 = () => (s2 = (Math.imul(s2, 1664525) + 1013904223) >>> 0) / 4294967296;
    const x0 = STAFF_X * TS + 7, w = TS - 14, y0 = STAFF_PATH_Y0 * TS, y1 = STAFF_PATH_Y1 * TS;
    g.fillStyle = '#7a6849'; g.fillRect(x0 - 2, y0, w + 4, y1 - y0);
    g.fillStyle = '#937d5a'; g.fillRect(x0, y0, w, y1 - y0);
    for (let y = y0; y < y1; y += 6) {
      g.fillStyle = 'rgba(70,58,38,.3)'; g.fillRect(x0 - 3 + r2() * 3, y, 2 + r2() * 2, 3 + r2() * 4);
      g.fillRect(x0 + w - r2() * 3, y + 2, 2 + r2() * 2, 3 + r2() * 4);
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

  // zebra crossing over the road north of the queue, where people turned back walk across
  g.fillStyle = 'rgba(240,240,232,.8)';
  for (let x = GATE_X0 * TS + 3; x < (GATE_X1 + 1) * TS - 6; x += 10) g.fillRect(x, ZEBRA_Y * TS + 3, 6, TS - 6);
  // metal pen along the queue: rails on both sides, posts, and a walk-through detector at the stop line
  {
    const y0 = (QUEUE_Y0 - 8) * TS, y1 = STOP_LINE_Y * TS, xs = [(FOOT_X - 4) * TS + 1, (FOOT_X + 1) * TS - 2];
    for (const x of xs) {
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x + 2, y0 + 2, 3, y1 - y0);
      g.fillStyle = '#9aa0a4'; g.fillRect(x, y0, 3, y1 - y0);
      g.fillStyle = '#5c6165';
      for (let y = y0; y <= y1; y += TS) g.fillRect(x - 1, y, 5, 5);
    }
    g.fillStyle = '#9aa0a4'; g.fillRect(xs[0], y0, 3, 3);
    const gx = FOOT_X * TS, gy = (STOP_LINE_Y - 1) * TS + 4; // detector frame across the path just behind the stop line
    g.fillStyle = '#5c6165'; g.fillRect(gx + 1, gy, 4, 5); g.fillRect(gx + TS - 7, gy, 4, 5);
    g.fillStyle = '#c4392f'; g.fillRect(gx + 1, gy - 1, TS - 6, 3);
  }

  // border strip + wall
  g.fillStyle = 'rgba(200,60,50,.18)';
  g.fillRect(0, (WALL_Y0 - 1) * TS, WORLD_W, 4 * TS);
  for (let x = 0; x < W; x++) {
    if ((x >= GATE_X0 && x <= GATE_X1) || x === FOOT_X || x === STAFF_X) continue;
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
    if (b.roofless) continue; // drawn on their own below (the prison)
    if (b.kind === 'ruin') { drawRuin(g, b); continue; }       // a garage built later is drawn over it (GameScene)
    if (b.kind === 'apartment') { drawApartment(g, b); continue; }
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
  // the road staff's hut, also without a roof: floor, walls with a door onto the verge and a window
  // onto the road, a desk and two chairs (the officer and the customs guard sit on them while idle)
  {
    const px = HUT_X * TS, py = HUT_Y * TS, w = HUT_W * TS, h = HUT_H * TS, t = 4, door = 22;
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(px + 4, py + 5, w, h);
    g.fillStyle = '#b9b2a2'; g.fillRect(px, py, w, h);                                      // floor
    g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 1;
    for (let y = py + 6; y < py + h; y += 6) { g.beginPath(); g.moveTo(px + t, y); g.lineTo(px + w - t, y); g.stroke(); }
    g.fillStyle = '#5a4632'; g.fillRect(px + w - t - 9, py + 10, 9, h - 20);              // desk along the east wall
    g.fillStyle = '#efe6cf'; g.fillRect(px + w - t - 7, py + 20, 5, 6); g.fillRect(px + w - t - 7, py + 40, 5, 6); // papers
    g.fillStyle = '#2d3a4f';                                                                // two chairs
    for (const cy of [py + 16, py + 48]) { g.beginPath(); g.arc(px + 36, cy, 7, 0, 7); g.fill(); g.fillRect(px + 25, cy - 8, 3, 16); }
    g.fillStyle = '#e4e7ea';                                                                // walls
    g.fillRect(px, py, w, t); g.fillRect(px, py + h - t, w, t); g.fillRect(px + w - t, py, t, h);
    g.fillRect(px, py, t, h / 2 - door / 2); g.fillRect(px, py + h / 2 + door / 2, t, h / 2 - door / 2); // west wall, door gap
    g.fillStyle = '#7fb3cf'; g.fillRect(px + 1, py + 8, t - 2, h / 2 - door / 2 - 12);       // window onto the road
    g.fillStyle = '#c4392f'; g.fillRect(px + t, py + t, w - 2 * t, 3);                      // red trim along the top wall
  }
  drawPrison(g);
  g.font = 'bold 13px system-ui,sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = 'rgba(255,255,255,.35)';
  g.fillText('NEIGHBOURING LAND', 12 * TS, 6 * TS);
  g.fillText('OUR COUNTRY', 12 * TS, (WALL_Y1 + 3) * TS);
  return c;
}

/**
 * The prison without its roof: concrete floor, thick outer walls with a doorway in the north wall, a
 * corridor along the north side and a row of cell slots, each with a bunk, a pillow, a blanket and a
 * bucket. The barred cell doors are drawn live (they slide open and shut), and so is the wall that
 * closes off a slot not yet built, so here there is only the gap for the doors.
 */
function drawPrison(g: CanvasRenderingContext2D) {
  const L = PRISON_LAYOUT, px = L.x * TS, py = L.y * TS, w = L.w * TS, h = L.h * TS, t = 5;
  const cellTop = py + TS, cw = cellWidth(L);
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(px + 5, py + 6, w, h);
  g.fillStyle = '#a7a59d'; g.fillRect(px, py, w, h);                     // corridor floor
  g.fillStyle = '#8f8d86'; g.fillRect(px, cellTop, w, h - TS);           // cell floors, a shade darker
  g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 1;
  for (let x = px + 8; x < px + w; x += 8) { g.beginPath(); g.moveTo(x, py + t); g.lineTo(x, py + h - t); g.stroke(); }
  for (let i = 0; i < L.maxCells; i++) {                                  // bunk with pillow and blanket, bucket
    const b = bunkRect(i, L), k = bucketSpot(i, L);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(b.x0 + 1.5, b.y0 + 2, b.x1 - b.x0, b.y1 - b.y0);
    g.fillStyle = '#6b5a44'; g.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    g.fillStyle = '#5d6b55'; g.fillRect(b.x0 + 1, b.y0 + 11, b.x1 - b.x0 - 2, b.y1 - b.y0 - 12);
    g.fillStyle = '#c9c2b0'; g.fillRect(b.x0 + 2, b.y0 + 2, b.x1 - b.x0 - 4, 7);
    g.fillStyle = '#55595c'; g.beginPath(); g.arc(k.x, k.y, 3.5, 0, 7); g.fill();
    g.fillStyle = '#3a3d40'; g.beginPath(); g.arc(k.x, k.y, 2.2, 0, 7); g.fill();
  }
  g.fillStyle = '#5b5e61';                                                // walls between the cells
  for (let i = 1; i < L.maxCells; i++) g.fillRect(px + i * cw - 2, cellTop, 4, h - TS);
  g.fillStyle = '#3e4144';                                                // the bar rail each door slides along
  g.fillRect(px, cellTop - 1.5, w, 3);
  g.fillStyle = '#6c7073';                                                // outer walls, doorway in the north wall
  const dx0 = (L.entranceX - L.x) * TS + px + 5, dx1 = dx0 + TS - 10;
  g.fillRect(px, py, dx0 - px, t); g.fillRect(dx1, py, px + w - dx1, t);
  g.fillRect(px, py + h - t, w, t); g.fillRect(px, py, t, h); g.fillRect(px + w - t, py, t, h);
  g.fillStyle = '#4d5154'; g.fillRect(dx0 - 2, py - 1, 3, t + 2); g.fillRect(dx1 - 1, py - 1, 3, t + 2); // door frame
  g.fillStyle = '#d8d2a8'; g.fillRect(px + w - 44, py - 9, 38, 10);                                 // sign over the wall
  g.fillStyle = '#2b2b2b'; g.font = 'bold 8px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('PRISON', px + w - 25, py - 3.5);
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

/**
 * The same person lying flat on their back, seen from above, head toward +x: legs and boots behind,
 * arms out to the sides. Same canvas size and centre as the standing sprite, so it swaps in place.
 * Used for the dead and the knocked out.
 */
export function renderPersonLyingSprite(p: PersonPalette, scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 32 * scale; c.height = 32 * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(16, 16);
  const limb = (x0: number, y0: number, x1: number, y1: number, w: number, col: string) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  };
  limb(-4, -2.2, -13, -4.5, 3.6, p.outline); limb(-4, 2.2, -13, 5.5, 3.6, p.outline);      // legs, a little apart
  limb(-4, -2.2, -12.6, -4.4, 2.2, '#3a3a34'); limb(-4, 2.2, -12.6, 5.4, 2.2, '#3a3a34');
  g.fillStyle = '#1f1f1c'; g.beginPath(); g.arc(-13.6, -4.7, 1.7, 0, 7); g.arc(-13.6, 5.8, 1.7, 0, 7); g.fill(); // boots
  limb(5, -4.6, 1, -11.5, 3, p.outline); limb(5, 4.6, 7.5, 11, 3, p.outline);             // arms flung out
  limb(5, -4.6, 1.3, -11, 1.8, p.jacket); limb(5, 4.6, 7.2, 10.5, 1.8, p.jacket);
  g.fillStyle = p.skin; g.beginPath(); g.arc(0.8, -12, 1.6, 0, 7); g.arc(7.8, 11.6, 1.6, 0, 7); g.fill(); // hands
  g.fillStyle = p.outline; g.beginPath(); g.ellipse(1, 0, 7.4, 5.8, 0, 0, 7); g.fill();    // torso
  g.fillStyle = p.jacket; g.beginPath(); g.ellipse(1, 0, 6, 4.4, 0, 0, 7); g.fill();
  g.fillStyle = p.skin; g.beginPath(); g.arc(10.5, 0.6, 3.8, 0, 7); g.fill();              // head, turned a little
  g.fillStyle = p.hat; g.beginPath(); g.arc(11.6, 0.6, 3.9, -Math.PI * 0.5, Math.PI * 0.5); g.fill(); // hair / cap
  return c;
}

/** Where the exhaust pipe opens, in sprite-local world px (x forward, y to the right). */
export const EXHAUST = { x: -21.5, y: 7.5 };

/**
 * Open-top military jeep seen from above, facing +x: chunky tyres, flared front wings, long flat hood
 * with a slatted grille, folded-flat windscreen, two bucket seats behind a roll bar, spare wheel on the
 * tailgate. Original art; drawn on a 44x32 world-px canvas.
 */
export function renderVehicleSprite(scale: number): HTMLCanvasElement {
  const w = 44, h = 32;
  const c = document.createElement('canvas');
  c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(w / 2, h / 2);
  const rr = (x: number, y: number, rw: number, rh: number, r: number) => {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + rw, y, x + rw, y + rh, r); g.arcTo(x + rw, y + rh, x, y + rh, r);
    g.arcTo(x, y + rh, x, y, r); g.arcTo(x, y, x + rw, y, r); g.closePath();
  };
  const OLIVE = '#5f6f3c', OLIVE_LIGHT = '#74864a', OLIVE_DARK = '#46532b', EDGE = '#262b1b';

  // exhaust pipe (rear right)
  g.fillStyle = '#151515'; g.fillRect(-22, 6.5, 5, 2);
  // tyres: chunky, sticking out past the body, with tread marks
  for (const [tx, ty] of [[-15, -14], [-15, 9], [9, -14], [9, 9]]) {
    g.fillStyle = '#161616'; rr(tx, ty, 9, 5, 1.6); g.fill();
    g.fillStyle = '#333'; for (let i = 1; i < 9; i += 2) g.fillRect(tx + i, ty + 0.6, 0.9, 3.8);
  }
  // body tub
  g.fillStyle = EDGE; rr(-19, -11, 37, 22, 3); g.fill();
  g.fillStyle = OLIVE; rr(-18, -10, 35, 20, 2.5); g.fill();
  // flared front wings over the front tyres
  g.fillStyle = EDGE; rr(6, -12.5, 13, 5, 2); g.fill(); rr(6, 7.5, 13, 5, 2); g.fill();
  g.fillStyle = OLIVE_DARK; rr(6.8, -11.8, 11.4, 3.6, 1.6); g.fill(); rr(6.8, 8.2, 11.4, 3.6, 1.6); g.fill();
  // hood: lighter panel with a centre crease
  g.fillStyle = OLIVE_LIGHT; rr(4, -7.5, 13, 15, 1.5); g.fill();
  g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(4, -0.4, 13, 0.8);
  // grille + headlamps at the nose
  g.fillStyle = EDGE; g.fillRect(17, -7, 2, 14);
  g.fillStyle = '#8c8c7a'; for (let y = -5.5; y <= 4.5; y += 2) g.fillRect(17.4, y, 1.4, 1);
  g.fillStyle = '#f2e7b0'; g.beginPath(); g.arc(18, -8.6, 1.5, 0, 7); g.arc(18, 8.6, 1.5, 0, 7); g.fill();
  // folded-flat windscreen frame across the cowl
  g.fillStyle = '#2f3524'; g.fillRect(1.5, -10, 2.5, 20);
  g.fillStyle = 'rgba(160,200,220,.55)'; g.fillRect(2, -8.5, 1.5, 17);
  // open cabin floor
  g.fillStyle = '#3a4426'; rr(-12, -8.5, 13, 17, 1.5); g.fill();
  // two bucket seats (driver on the left of the direction of travel)
  for (const sy of [-7.5, 1.5]) {
    g.fillStyle = '#2b2b25'; rr(-9, sy, 7, 6, 1.4); g.fill();
    g.fillStyle = '#4a463a'; rr(-8.2, sy + 0.8, 4.2, 4.4, 1); g.fill();
  }
  // steering wheel in front of the driver
  g.strokeStyle = '#111'; g.lineWidth = 1.1; g.beginPath(); g.arc(-0.6, -4.5, 2.2, 0, 7); g.stroke();
  // roll bar behind the seats
  g.fillStyle = '#20241a'; g.fillRect(-11.5, -10, 1.8, 20);
  // rear bed + tailgate
  g.fillStyle = OLIVE_DARK; rr(-17.5, -8.5, 5.5, 17, 1); g.fill();
  // spare wheel on the tailgate
  g.fillStyle = '#161616'; g.beginPath(); g.arc(-18.6, 0, 3.3, 0, 7); g.fill();
  g.fillStyle = '#4a4a44'; g.beginPath(); g.arc(-18.6, 0, 1.3, 0, 7); g.fill();
  // white star on the hood for a military look
  g.fillStyle = 'rgba(235,235,220,.85)'; g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 1.3 : 3.1;
    g.lineTo(10.5 + Math.sin(a) * r, Math.cos(a) * r);
  }
  g.closePath(); g.fill();
  return c;
}

/**
 * A civilian saloon seen from above, facing +x, in `paint`: rounded body, bonnet, windscreen, roof,
 * rear window and boot; driver on the left. Original art on the same 44x32 canvas as the jeep.
 */
export function renderCarSprite(paint: string, scale: number): HTMLCanvasElement {
  const w = 44, h = 32;
  const c = document.createElement('canvas');
  c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(w / 2, h / 2);
  const rr = (x: number, y: number, rw: number, rh: number, r: number) => {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + rw, y, x + rw, y + rh, r); g.arcTo(x + rw, y + rh, x, y + rh, r);
    g.arcTo(x, y + rh, x, y, r); g.arcTo(x, y, x + rw, y, r); g.closePath();
  };
  g.fillStyle = '#151515'; g.fillRect(-22, 6, 4, 2);                                       // exhaust
  for (const [tx, ty] of [[-14, -12.5], [-14, 8.5], [8, -12.5], [8, 8.5]]) { g.fillStyle = '#141414'; rr(tx, ty, 8, 4, 1.4); g.fill(); }
  g.fillStyle = 'rgba(0,0,0,.55)'; rr(-20, -11, 40, 22, 6); g.fill();                     // body edge
  g.fillStyle = paint; rr(-19.2, -10.2, 38.4, 20.4, 5.5); g.fill();
  g.fillStyle = 'rgba(255,255,255,.14)'; rr(5, -8, 13, 16, 3); g.fill();                    // bonnet sheen
  g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(5, -0.4, 13, 0.8);
  g.fillStyle = '#9cc3d6'; rr(0, -8.5, 5, 17, 1.6); g.fill();                              // windscreen
  g.fillStyle = 'rgba(0,0,0,.25)'; rr(-11, -8.8, 11.5, 17.6, 2); g.fill();                  // roof shadow line
  g.fillStyle = paint; rr(-10.5, -8.2, 10.5, 16.4, 2); g.fill();                           // roof
  g.fillStyle = 'rgba(255,255,255,.12)'; rr(-9.5, -7, 8.5, 5, 1.5); g.fill();
  g.fillStyle = '#86aebf'; rr(-15, -7.5, 4, 15, 1.4); g.fill();                            // rear window
  g.fillStyle = '#f4ebbd'; g.beginPath(); g.arc(18.4, -7, 1.4, 0, 7); g.arc(18.4, 7, 1.4, 0, 7); g.fill(); // headlamps
  g.fillStyle = '#c0392b'; g.fillRect(-19.6, -8.5, 1.2, 3); g.fillRect(-19.6, 5.5, 1.2, 3);                  // tail lamps
  g.fillStyle = '#222'; g.fillRect(1, -11.2, 2, 1.6); g.fillRect(1, 9.6, 2, 1.6);                              // mirrors
  return c;
}

export { H };

/**
 * The cleanup crew's box van seen from above, facing +x: a short cab with a windscreen and an amber
 * beacon on its roof, then a long windowless cargo box in charcoal with roof ribs, a grey stripe
 * down each side and two rear doors (the crew loads through the back). Original art; drawn on a
 * 54x34 world-px canvas, centred like the other vehicles.
 */
export function renderVanSprite(scale: number, paint?: string): HTMLCanvasElement {
  const w = 54, h = 34, L = VAN.length / 2, Wd = VAN.width / 2;
  const c = document.createElement('canvas');
  c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.translate(w / 2, h / 2);
  const rr = (x: number, y: number, rw: number, rh: number, r: number) => {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + rw, y, x + rw, y + rh, r); g.arcTo(x + rw, y + rh, x, y + rh, r);
    g.arcTo(x, y + rh, x, y, r); g.arcTo(x, y, x + rw, y, r); g.closePath();
  };
  const BODY = paint ?? '#2a2c30', BODY_LIGHT = paint ?? '#3a3d42', EDGE = '#0e0f11'; // painted vans (trucks, buses) use one body colour
  g.fillStyle = '#151515'; g.fillRect(-L - 1, 7.5, 4, 2);                                       // exhaust
  for (const [tx, ty] of [[-L + 5, -Wd - 1.5], [-L + 5, Wd - 2.5], [L - 15, -Wd - 1.5], [L - 15, Wd - 2.5]]) {
    g.fillStyle = '#121212'; rr(tx, ty, 9, 4, 1.4); g.fill();                                      // tyres
  }
  g.fillStyle = EDGE; rr(-L, -Wd, VAN.length, VAN.width, 3); g.fill();                           // body edge
  // cab: rounded nose, bonnet, windscreen, cab roof with the beacon
  g.fillStyle = BODY_LIGHT; rr(L - 14, -Wd + 1, 13.5, VAN.width - 2, 4); g.fill();
  g.fillStyle = 'rgba(255,255,255,.1)'; rr(L - 6, -Wd + 3, 5, VAN.width - 6, 2); g.fill();
  g.fillStyle = '#8fb3c6'; rr(L - 11, -Wd + 2.5, 4, VAN.width - 5, 1.4); g.fill();               // windscreen
  g.fillStyle = BODY; rr(L - 16, -Wd + 2, 5.5, VAN.width - 4, 1.2); g.fill();                    // cab roof
  g.fillStyle = '#e8902a'; g.beginPath(); g.arc(L - 13.2, 0, 1.9, 0, 7); g.fill();               // amber beacon
  g.fillStyle = 'rgba(255,220,150,.7)'; g.beginPath(); g.arc(L - 13.6, -0.5, 0.8, 0, 7); g.fill();
  g.fillStyle = '#f2e9bd'; g.beginPath(); g.arc(L - 1.2, -Wd + 3.5, 1.4, 0, 7); g.arc(L - 1.2, Wd - 3.5, 1.4, 0, 7); g.fill(); // headlamps
  g.fillStyle = '#1a1a1a'; g.fillRect(L - 12, -Wd - 1.2, 2, 1.6); g.fillRect(L - 12, Wd - 0.4, 2, 1.6);                          // mirrors
  // cargo box: a little wider than the cab, with roof ribs and a grey side stripe
  g.fillStyle = EDGE; rr(-L, -Wd, VAN.length - 16, VAN.width, 2.5); g.fill();
  g.fillStyle = BODY; rr(-L + 1, -Wd + 1, VAN.length - 18, VAN.width - 2, 2); g.fill();
  g.fillStyle = 'rgba(0,0,0,.28)'; for (let x = -L + 6; x < L - 18; x += 5) g.fillRect(x, -Wd + 2, 1, VAN.width - 4);
  g.fillStyle = 'rgba(255,255,255,.06)'; rr(-L + 3, -Wd + 3, VAN.length - 22, 6, 1.5); g.fill();
  g.fillStyle = '#9a9ea4'; g.fillRect(-L + 1, -Wd + 1, VAN.length - 18, 1.2); g.fillRect(-L + 1, Wd - 2.2, VAN.length - 18, 1.2);
  // rear doors: split down the middle, with handles and red tail lamps
  g.fillStyle = '#1e2024'; g.fillRect(-L, -Wd + 2, 2.2, VAN.width - 4);
  g.fillStyle = '#5c6066'; g.fillRect(-L, -0.35, 2.2, 0.7);
  g.fillStyle = '#b8bcc0'; g.fillRect(-L + 0.6, -2.6, 1, 1.4); g.fillRect(-L + 0.6, 1.2, 1, 1.4);
  g.fillStyle = '#c0392b'; g.fillRect(-L - 0.4, -Wd + 1.5, 1.4, 3); g.fillRect(-L - 0.4, Wd - 4.5, 1.4, 3);
  return c;
}
